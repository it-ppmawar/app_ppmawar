use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use chrono::{NaiveDateTime, Utc};
use serde_json::{Map, Value};
use sqlx::mysql::MySqlRow;
use sqlx::{MySqlPool, Row};
use tokio::sync::{Notify, RwLock, mpsc};

const MAX_PER_DISPATCH: i64 = 10;
const SUBSCRIBER_CHANNEL_CAPACITY: usize = 64;
const STALE_RECOVERY_INTERVAL: Duration = Duration::from_secs(15);

#[derive(Debug, Clone)]
pub struct PanggilanBroadcastItem {
    pub row_json: Value,
    pub nama_asrama: Option<String>,
    pub claimed_at: String,
}

#[derive(Debug, Clone)]
pub struct SubscriberEvent {
    pub payload_json: String,
}

struct Subscriber {
    device_id: String,
    asrama: Option<String>,
    tx: mpsc::Sender<SubscriberEvent>,
}

/// Guard RAII agar subscriber otomatis dibersihkan begitu koneksi SSE ditutup/drop.
pub struct SubscriptionGuard {
    hub: Arc<PanggilanHub>,
    sub_id: u64,
}

impl Drop for SubscriptionGuard {
    fn drop(&mut self) {
        let hub = Arc::clone(&self.hub);
        let sub_id = self.sub_id;
        tokio::spawn(async move {
            hub.unsubscribe(sub_id).await;
        });
    }
}

/// Shared O(1) Dispatcher Hub untuk SSE perangkat TOA.
///
/// Perbedaan arsitektural vs polling per-klien:
/// - Hanya 1 background loop untuk seluruh server (bukan N loop × N perangkat).
/// - Jika 0 perangkat tersambung -> 0 query MySQL.
/// - Bisa dibangunkan instan via `notify_new_call()` (webhook internal) tanpa menunggu interval poll.
/// - Tetap memakai MySQL sebagai antrean tahan banting (*durable queue*) + pemulihan stale > 90 detik,
///   sehingga tetap aman lintas-proses saat Next.js dan Rust berjalan berdampingan.
pub struct PanggilanHub {
    subscribers: RwLock<HashMap<u64, Subscriber>>,
    next_id: AtomicU64,
    notify: Notify,
    dispatched_total: AtomicU64,
    db_cycles_total: AtomicU64,
}

impl PanggilanHub {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            subscribers: RwLock::new(HashMap::new()),
            next_id: AtomicU64::new(1),
            notify: Notify::new(),
            dispatched_total: AtomicU64::new(0),
            db_cycles_total: AtomicU64::new(0),
        })
    }

    pub async fn subscribe(
        self: &Arc<Self>,
        device_id: String,
        asrama: Option<String>,
    ) -> (mpsc::Receiver<SubscriberEvent>, SubscriptionGuard) {
        let sub_id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel(SUBSCRIBER_CHANNEL_CAPACITY);

        let normalized_asrama = asrama
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        {
            let mut guard = self.subscribers.write().await;
            guard.insert(
                sub_id,
                Subscriber {
                    device_id,
                    asrama: normalized_asrama,
                    tx,
                },
            );
        }

        // Bangunkan dispatcher segera saat ada perangkat baru tersambung agar antrean pending langsung dikirim.
        self.notify.notify_one();

        let sub_guard = SubscriptionGuard {
            hub: Arc::clone(self),
            sub_id,
        };
        (rx, sub_guard)
    }

    async fn unsubscribe(&self, sub_id: u64) {
        let mut guard = self.subscribers.write().await;
        guard.remove(&sub_id);
    }

    /// Bangunkan dispatcher secara instan (dipanggil oleh webhook internal /api/internal/panggilan/notify).
    pub fn notify_new_call(&self) {
        self.notify.notify_one();
    }

    pub async fn active_client_count(&self) -> usize {
        self.subscribers.read().await.len()
    }

    pub fn dispatched_total(&self) -> u64 {
        self.dispatched_total.load(Ordering::Relaxed)
    }

    pub fn db_cycles_total(&self) -> u64 {
        self.db_cycles_total.load(Ordering::Relaxed)
    }

    /// Jalankan 1 dispatcher terpusat untuk seluruh server.
    pub fn spawn_dispatcher(
        self: Arc<Self>,
        pool: MySqlPool,
        poll_interval: Duration,
        stale_seconds: i64,
    ) {
        tokio::spawn(async move {
            let mut last_stale_sweep: Option<Instant> = None;

            loop {
                let (has_subscribers, has_wildcard, target_asramas) = self.snapshot_targets().await;

                if !has_subscribers {
                    // 0 perangkat tersambung -> tidur total tanpa menyentuh MySQL sama sekali.
                    self.notify.notified().await;
                    continue;
                }

                let run_stale_sweep = last_stale_sweep
                    .map(|t| t.elapsed() >= STALE_RECOVERY_INTERVAL)
                    .unwrap_or(true);
                if run_stale_sweep {
                    last_stale_sweep = Some(Instant::now());
                }

                match self
                    .poll_and_claim(
                        &pool,
                        has_wildcard,
                        &target_asramas,
                        stale_seconds,
                        run_stale_sweep,
                    )
                    .await
                {
                    Ok(items) => {
                        if !items.is_empty() {
                            self.fan_out(items).await;
                        }
                    }
                    Err(err) => {
                        tracing::error!(error = %err, "PanggilanHub DB poll cycle failed");
                    }
                }

                tokio::select! {
                    _ = tokio::time::sleep(poll_interval) => {}
                    _ = self.notify.notified() => {}
                }
            }
        });
    }

    async fn snapshot_targets(&self) -> (bool, bool, Vec<String>) {
        let guard = self.subscribers.read().await;
        if guard.is_empty() {
            return (false, false, Vec::new());
        }

        let mut has_wildcard = false;
        let mut asrama_set = HashSet::new();

        for sub in guard.values() {
            match &sub.asrama {
                None => has_wildcard = true,
                Some(name) => {
                    asrama_set.insert(name.clone());
                }
            }
        }

        (true, has_wildcard, asrama_set.into_iter().collect())
    }

    async fn poll_and_claim(
        &self,
        pool: &MySqlPool,
        has_wildcard: bool,
        target_asramas: &[String],
        stale_seconds: i64,
        run_stale_sweep: bool,
    ) -> Result<Vec<PanggilanBroadcastItem>, sqlx::Error> {
        self.db_cycles_total.fetch_add(1, Ordering::Relaxed);

        let mut tx = pool.begin().await?;

        // STEP 1: Auto-recovery panggilan yang gantung > stale_seconds (maks 1x per 15 detik untuk seluruh server)
        if run_stale_sweep {
            sqlx::query(
                "UPDATE panggilan_santri
                 SET status = 'pending', dibacakan_at = NULL
                 WHERE status = 'dibacakan'
                   AND dibacakan_at < DATE_SUB(NOW(), INTERVAL ? SECOND)
                   AND DATE(created_at) = CURDATE()",
            )
            .bind(stale_seconds)
            .execute(&mut *tx)
            .await?;
        }

        // STEP 2: SELECT pending FIFO sesuai cakupan asrama yang benar-benar punya perangkat TOA online
        let rows: Vec<MySqlRow> = if has_wildcard {
            sqlx::query(
                "SELECT * FROM panggilan_santri
                 WHERE status = 'pending'
                 ORDER BY id ASC
                 LIMIT ?
                 FOR UPDATE",
            )
            .bind(MAX_PER_DISPATCH)
            .fetch_all(&mut *tx)
            .await?
        } else if target_asramas.is_empty() {
            tx.commit().await?;
            return Ok(Vec::new());
        } else {
            let placeholders = vec!["?"; target_asramas.len()].join(",");
            let sql = format!(
                "SELECT * FROM panggilan_santri
                 WHERE status = 'pending'
                   AND (nama_asrama IN ({placeholders}) OR nama_asrama IS NULL OR nama_asrama = '')
                 ORDER BY id ASC
                 LIMIT ?
                 FOR UPDATE"
            );
            let mut query = sqlx::query(&sql);
            for asrama in target_asramas {
                query = query.bind(asrama);
            }
            query = query.bind(MAX_PER_DISPATCH);
            query.fetch_all(&mut *tx).await?
        };

        if rows.is_empty() {
            tx.commit().await?;
            return Ok(Vec::new());
        }

        // STEP 3: Kumpulkan ID dan UPDATE atomik ke 'dibacakan'
        let mut ids: Vec<i64> = Vec::with_capacity(rows.len());
        let mut items: Vec<PanggilanBroadcastItem> = Vec::with_capacity(rows.len());
        let claimed_at = Utc::now().to_rfc3339();

        for row in &rows {
            if let Ok(id) = row.try_get::<i64, _>("id") {
                ids.push(id);
                let nama_asrama: Option<String> = row.try_get("nama_asrama").ok().flatten();
                let row_json = panggilan_row_to_json(row);
                items.push(PanggilanBroadcastItem {
                    row_json,
                    nama_asrama,
                    claimed_at: claimed_at.clone(),
                });
            }
        }

        if !ids.is_empty() {
            let placeholders = vec!["?"; ids.len()].join(",");
            let update_sql = format!(
                "UPDATE panggilan_santri
                 SET status = 'dibacakan', dibacakan_at = NOW()
                 WHERE id IN ({placeholders})"
            );
            let mut update_q = sqlx::query(&update_sql);
            for id in &ids {
                update_q = update_q.bind(*id);
            }
            update_q.execute(&mut *tx).await?;
        }

        tx.commit().await?;
        Ok(items)
    }

    async fn fan_out(&self, items: Vec<PanggilanBroadcastItem>) {
        let mut dead_subs: Vec<u64> = Vec::new();

        {
            let guard = self.subscribers.read().await;
            for item in &items {
                for (&sub_id, sub) in guard.iter() {
                    let matches = if let (Some(sub_asrama), Some(row_asrama)) =
                        (&sub.asrama, &item.nama_asrama)
                    {
                        let trimmed = row_asrama.trim();
                        trimmed.is_empty() || sub_asrama.eq_ignore_ascii_case(trimmed)
                    } else {
                        true
                    };

                    if !matches {
                        continue;
                    }

                    let mut obj = match &item.row_json {
                        Value::Object(m) => m.clone(),
                        _ => Map::new(),
                    };
                    obj.insert("status".to_string(), Value::String("dibacakan".to_string()));
                    obj.insert(
                        "_device_id".to_string(),
                        Value::String(sub.device_id.clone()),
                    );
                    obj.insert(
                        "_claimed_at".to_string(),
                        Value::String(item.claimed_at.clone()),
                    );

                    if let Ok(payload_json) = serde_json::to_string(&Value::Object(obj)) {
                        match sub.tx.try_send(SubscriberEvent { payload_json }) {
                            Ok(()) => {
                                self.dispatched_total.fetch_add(1, Ordering::Relaxed);
                            }
                            Err(mpsc::error::TrySendError::Closed(_)) => {
                                dead_subs.push(sub_id);
                            }
                            Err(mpsc::error::TrySendError::Full(_)) => {
                                tracing::warn!(
                                    device_id = %sub.device_id,
                                    "SSE subscriber queue full; dropping duplicate/lagging event"
                                );
                            }
                        }
                    }
                }
            }
        }

        if !dead_subs.is_empty() {
            let mut guard = self.subscribers.write().await;
            for id in dead_subs {
                guard.remove(&id);
            }
        }
    }
}

/// Konversi dinamis `MySqlRow` dari `panggilan_santri` ke JSON dengan kompatibilitas penuh
/// terhadap skema lama maupun baru (termasuk kolom opsional `volume` & `rate`).
fn panggilan_row_to_json(row: &MySqlRow) -> Value {
    let mut map = Map::new();

    insert_opt_i64(&mut map, row, "id");
    insert_opt_i64(&mut map, row, "santri_id");
    insert_opt_str(&mut map, row, "santri_nama");
    insert_opt_str(&mut map, row, "santri_nama_panggilan");
    insert_opt_i64(&mut map, row, "kamar_id");
    insert_opt_str(&mut map, row, "nama_kamar");
    insert_opt_str(&mut map, row, "nama_asrama");
    insert_opt_i64(&mut map, row, "dipanggil_oleh");
    insert_opt_str(&mut map, row, "peran_pemanggil");
    insert_opt_str(&mut map, row, "nama_pemanggil");
    insert_opt_i64(&mut map, row, "format_id");
    insert_opt_str(&mut map, row, "teks_panggilan");
    insert_opt_str(&mut map, row, "tujuan");
    insert_opt_i64(&mut map, row, "pengulangan");
    insert_opt_str(&mut map, row, "bahasa");
    insert_opt_str(&mut map, row, "segmen_tts");
    insert_opt_str(&mut map, row, "jenis_suara");
    insert_opt_str(&mut map, row, "tipe_panggilan");
    insert_opt_str(&mut map, row, "nada_bel");
    insert_opt_str(&mut map, row, "mode_suara");
    insert_opt_f64(&mut map, row, "volume");
    insert_opt_f64(&mut map, row, "rate");
    insert_opt_str(&mut map, row, "rutin_key");
    insert_opt_str(&mut map, row, "status");
    insert_opt_datetime(&mut map, row, "dibacakan_at");
    insert_opt_datetime(&mut map, row, "created_at");

    Value::Object(map)
}

fn insert_opt_i64(map: &mut Map<String, Value>, row: &MySqlRow, col: &str) {
    if let Ok(val) = row.try_get::<Option<i64>, _>(col) {
        map.insert(col.to_string(), val.map(Value::from).unwrap_or(Value::Null));
    } else if let Ok(val) = row.try_get::<Option<i32>, _>(col) {
        map.insert(col.to_string(), val.map(Value::from).unwrap_or(Value::Null));
    } else if let Ok(val) = row.try_get::<Option<i8>, _>(col) {
        map.insert(col.to_string(), val.map(Value::from).unwrap_or(Value::Null));
    }
}

fn insert_opt_f64(map: &mut Map<String, Value>, row: &MySqlRow, col: &str) {
    if let Ok(Some(val)) = row.try_get::<Option<f64>, _>(col)
        && let Some(num) = serde_json::Number::from_f64(val)
    {
        map.insert(col.to_string(), Value::Number(num));
    } else if let Ok(Some(val)) = row.try_get::<Option<f32>, _>(col)
        && let Some(num) = serde_json::Number::from_f64(f64::from(val))
    {
        map.insert(col.to_string(), Value::Number(num));
    }
}

fn insert_opt_str(map: &mut Map<String, Value>, row: &MySqlRow, col: &str) {
    if let Ok(val) = row.try_get::<Option<String>, _>(col) {
        map.insert(
            col.to_string(),
            val.map(Value::String).unwrap_or(Value::Null),
        );
    }
}

fn insert_opt_datetime(map: &mut Map<String, Value>, row: &MySqlRow, col: &str) {
    if let Ok(val) = row.try_get::<Option<NaiveDateTime>, _>(col) {
        map.insert(
            col.to_string(),
            val.map(|dt| Value::String(dt.format("%Y-%m-%dT%H:%M:%S").to_string()))
                .unwrap_or(Value::Null),
        );
    }
}
