use std::collections::HashSet;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use chrono::Utc;
use serde::Serialize;
use sqlx::{MySqlPool, Row};
use tokio::sync::RwLock;

pub const DESCRIPTOR_DIM: usize = 128;
pub const DEFAULT_THRESHOLD: f32 = 0.45;

#[derive(Debug, Clone)]
pub struct FaceEntry {
    pub murid_id: i64,
    pub nama: String,
    pub nis: Option<String>,
    pub jenis_kelamin: Option<String>,
    pub kelas_madin_id: Option<i64>,
    pub kelas_madin_2_id: Option<i64>,
    pub kelas_quran_id: Option<i64>,
    pub kamar_id: Option<i64>,
    pub descriptor: [f32; DESCRIPTOR_DIM],
}

#[derive(Debug, Clone)]
pub struct FaceSnapshot {
    pub entries: Vec<FaceEntry>,
    pub loaded_at: Option<String>,
}

impl FaceSnapshot {
    fn empty() -> Self {
        Self {
            entries: Vec::new(),
            loaded_at: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct FaceMatchHit {
    pub murid_id: i64,
    pub nama: String,
    pub nis: Option<String>,
    pub score: i32,
    pub distance: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct FaceMatchOutcome {
    pub matched: bool,
    pub hit: Option<FaceMatchHit>,
    pub best_distance: Option<f32>,
    pub candidates: usize,
    pub elapsed_us: u128,
}

#[derive(Debug, Clone, Serialize)]
pub struct FaceIndexStats {
    pub entries: usize,
    pub approx_bytes: usize,
    pub loaded_at: Option<String>,
    pub matches_total: u64,
    pub reloads_total: u64,
}

#[derive(Debug, Clone, Default)]
pub struct FaceScopeFilter {
    pub allowed_murid_ids: Option<HashSet<i64>>,
    pub jenis_kelamin: Option<String>,
    pub kelas_madin_id: Option<i64>,
    pub kelas_quran_id: Option<i64>,
    pub kamar_id: Option<i64>,
}

impl FaceScopeFilter {
    fn matches(&self, entry: &FaceEntry) -> bool {
        if let Some(allowed) = &self.allowed_murid_ids
            && !allowed.contains(&entry.murid_id)
        {
            return false;
        }
        if let Some(jk) = &self.jenis_kelamin
            && entry
                .jenis_kelamin
                .as_deref()
                .map(|v| !v.eq_ignore_ascii_case(jk))
                .unwrap_or(true)
        {
            return false;
        }
        if let Some(km) = self.kelas_madin_id
            && entry.kelas_madin_id != Some(km)
            && entry.kelas_madin_2_id != Some(km)
        {
            return false;
        }
        if let Some(kq) = self.kelas_quran_id
            && entry.kelas_quran_id != Some(kq)
        {
            return false;
        }
        if let Some(kamar) = self.kamar_id
            && entry.kamar_id != Some(kamar)
        {
            return false;
        }
        true
    }
}

/// Engine pencocokan vektor wajah 128-dimensi di RAM Rust.
/// Memakai `Arc<FaceSnapshot>` agar pembacaan saat scan berjalan lock-free (~50-150 mikrodetik)
/// dan memori sangat hemat (~512 byte vektor per santri).
pub struct FaceIndex {
    snapshot: RwLock<Arc<FaceSnapshot>>,
    matches_total: AtomicU64,
    reloads_total: AtomicU64,
}

impl FaceIndex {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            snapshot: RwLock::new(Arc::new(FaceSnapshot::empty())),
            matches_total: AtomicU64::new(0),
            reloads_total: AtomicU64::new(0),
        })
    }

    pub async fn reload_from_db(&self, pool: &MySqlPool) -> Result<usize, sqlx::Error> {
        // Pastikan tabel murid_face tersedia tanpa error jika belum pernah enrollment
        let _ = sqlx::query(
            "CREATE TABLE IF NOT EXISTS murid_face (
                murid_id INT PRIMARY KEY,
                descriptor JSON NOT NULL,
                foto_source VARCHAR(255) DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        )
        .execute(pool)
        .await;

        let rows = sqlx::query(
            "SELECT mf.murid_id, m.nama, m.nis, m.jenis_kelamin,
                    m.kelas_madin_id, m.kelas_madin_2_id, m.kelas_quran_id, m.kamar_id,
                    CAST(mf.descriptor AS CHAR) AS descriptor_text
             FROM murid_face mf
             JOIN murid m ON mf.murid_id = m.murid_id
             ORDER BY m.nama ASC",
        )
        .fetch_all(pool)
        .await?;

        let mut entries = Vec::with_capacity(rows.len());
        for row in rows {
            let Ok(murid_id) = row.try_get::<i64, _>("murid_id") else {
                continue;
            };
            let Ok(desc_text) = row.try_get::<String, _>("descriptor_text") else {
                continue;
            };
            let Some(descriptor) = parse_descriptor_json(&desc_text) else {
                continue;
            };

            let nama: String = row.try_get("nama").unwrap_or_default();
            entries.push(FaceEntry {
                murid_id,
                nama,
                nis: row.try_get("nis").ok().flatten(),
                jenis_kelamin: row.try_get("jenis_kelamin").ok().flatten(),
                kelas_madin_id: try_opt_i64(&row, "kelas_madin_id"),
                kelas_madin_2_id: try_opt_i64(&row, "kelas_madin_2_id"),
                kelas_quran_id: try_opt_i64(&row, "kelas_quran_id"),
                kamar_id: try_opt_i64(&row, "kamar_id"),
                descriptor,
            });
        }

        let count = entries.len();
        let next_snapshot = Arc::new(FaceSnapshot {
            entries,
            loaded_at: Some(Utc::now().to_rfc3339()),
        });

        {
            let mut guard = self.snapshot.write().await;
            *guard = next_snapshot;
        }
        self.reloads_total.fetch_add(1, Ordering::Relaxed);
        tracing::info!(entries = count, "FaceIndex berhasil dimuat ke RAM Rust");
        Ok(count)
    }

    pub fn spawn_periodic_refresh(self: Arc<Self>, pool: MySqlPool, refresh_interval: Duration) {
        tokio::spawn(async move {
            loop {
                if let Err(err) = self.reload_from_db(&pool).await {
                    tracing::warn!(error = %err, "Gagal memuat FaceIndex dari MySQL (akan dicoba lagi)");
                }
                tokio::time::sleep(refresh_interval).await;
            }
        });
    }

    pub async fn snapshot(&self) -> Arc<FaceSnapshot> {
        Arc::clone(&*self.snapshot.read().await)
    }

    pub async fn count_in_scope(&self, filter: &FaceScopeFilter) -> (usize, usize, Option<String>) {
        let snap = self.snapshot().await;
        let total = snap.entries.len();
        let scoped = snap.entries.iter().filter(|e| filter.matches(e)).count();
        (total, scoped, snap.loaded_at.clone())
    }

    pub async fn match_descriptor(
        &self,
        probe: &[f32; DESCRIPTOR_DIM],
        threshold: f32,
        filter: &FaceScopeFilter,
    ) -> FaceMatchOutcome {
        let started = Instant::now();
        let snap = self.snapshot().await;
        let threshold_sq = threshold * threshold;

        let mut best_dist_sq = f32::INFINITY;
        let mut best_entry: Option<&FaceEntry> = None;
        let mut candidates = 0usize;

        for entry in &snap.entries {
            if !filter.matches(entry) {
                continue;
            }
            candidates += 1;
            let dist_sq = squared_euclidean_128(probe, &entry.descriptor);
            if dist_sq < best_dist_sq {
                best_dist_sq = dist_sq;
                best_entry = Some(entry);
            }
        }

        self.matches_total.fetch_add(1, Ordering::Relaxed);
        let elapsed_us = started.elapsed().as_micros();

        let best_distance = if best_dist_sq.is_finite() {
            Some(best_dist_sq.sqrt())
        } else {
            None
        };

        if let (Some(entry), Some(dist)) = (best_entry, best_distance)
            && best_dist_sq < threshold_sq
        {
            let similarity = ((1.0 - dist / 0.6) * 100.0).round().clamp(0.0, 100.0) as i32;
            return FaceMatchOutcome {
                matched: true,
                hit: Some(FaceMatchHit {
                    murid_id: entry.murid_id,
                    nama: entry.nama.clone(),
                    nis: entry.nis.clone(),
                    score: similarity,
                    distance: (dist * 10_000.0).round() / 10_000.0,
                }),
                best_distance: Some((dist * 10_000.0).round() / 10_000.0),
                candidates,
                elapsed_us,
            };
        }

        FaceMatchOutcome {
            matched: false,
            hit: None,
            best_distance: best_distance.map(|d| (d * 10_000.0).round() / 10_000.0),
            candidates,
            elapsed_us,
        }
    }

    pub async fn stats(&self) -> FaceIndexStats {
        let snap = self.snapshot().await;
        let entries = snap.entries.len();
        let approx_bytes = entries * (std::mem::size_of::<FaceEntry>() + 48);
        FaceIndexStats {
            entries,
            approx_bytes,
            loaded_at: snap.loaded_at.clone(),
            matches_total: self.matches_total.load(Ordering::Relaxed),
            reloads_total: self.reloads_total.load(Ordering::Relaxed),
        }
    }
}

/// Menghitung kuadrat jarak Euclidean 128-dimensi (auto-vectorized SIMD oleh LLVM).
#[inline]
pub fn squared_euclidean_128(a: &[f32; DESCRIPTOR_DIM], b: &[f32; DESCRIPTOR_DIM]) -> f32 {
    a.iter()
        .zip(b.iter())
        .map(|(x, y)| {
            let d = x - y;
            d * d
        })
        .sum()
}

pub fn parse_descriptor_slice(raw: &[f32]) -> Option<[f32; DESCRIPTOR_DIM]> {
    if raw.len() != DESCRIPTOR_DIM || !raw.iter().all(|v| v.is_finite()) {
        return None;
    }
    let mut arr = [0.0f32; DESCRIPTOR_DIM];
    arr.copy_from_slice(raw);
    Some(arr)
}

fn parse_descriptor_json(raw: &str) -> Option<[f32; DESCRIPTOR_DIM]> {
    let vec: Vec<f32> = serde_json::from_str(raw).ok()?;
    parse_descriptor_slice(&vec)
}

fn try_opt_i64(row: &sqlx::mysql::MySqlRow, col: &str) -> Option<i64> {
    row.try_get::<Option<i64>, _>(col)
        .ok()
        .flatten()
        .or_else(|| {
            row.try_get::<Option<i32>, _>(col)
                .ok()
                .flatten()
                .map(i64::from)
        })
}

/// Resolve daftar `murid_id` yang berhak di-scan oleh sebuah `quick_absen` token (`tipe` + `jadwal_id`).
pub async fn resolve_quick_token_murid_ids(
    pool: &MySqlPool,
    tipe: &str,
    jadwal_id: i64,
) -> Result<HashSet<i64>, sqlx::Error> {
    let mut allowed = HashSet::new();

    match tipe {
        "madin" => {
            let primary = sqlx::query(
                "SELECT jadwal_id, guru_id, hari,
                        CAST(jam_mulai AS CHAR) AS jam_mulai,
                        CAST(jam_selesai AS CHAR) AS jam_selesai,
                        kelas_madin_id
                 FROM jadwal_madin WHERE jadwal_id = ? LIMIT 1",
            )
            .bind(jadwal_id)
            .fetch_optional(pool)
            .await?;

            let Some(p) = primary else {
                return Ok(allowed);
            };
            let guru_id: i64 = try_opt_i64(&p, "guru_id").unwrap_or(0);
            let hari: String = p.try_get("hari").unwrap_or_default();
            let jam_mulai: String = p.try_get("jam_mulai").unwrap_or_default();
            let jam_selesai: String = p.try_get("jam_selesai").unwrap_or_default();

            let mut kelas_ids: HashSet<i64> = HashSet::new();
            if let Some(kid) = try_opt_i64(&p, "kelas_madin_id") {
                kelas_ids.insert(kid);
            }

            let comb_rows = sqlx::query(
                "SELECT DISTINCT kelas_madin_id FROM jadwal_madin
                 WHERE (guru_id = ? OR jadwal_id = ?) AND hari = ? AND jam_mulai = ? AND jam_selesai = ?",
            )
            .bind(guru_id)
            .bind(jadwal_id)
            .bind(&hari)
            .bind(&jam_mulai)
            .bind(&jam_selesai)
            .fetch_all(pool)
            .await?;

            for r in comb_rows {
                if let Some(kid) = try_opt_i64(&r, "kelas_madin_id") {
                    kelas_ids.insert(kid);
                }
            }

            if kelas_ids.is_empty() {
                return Ok(allowed);
            }

            let kids: Vec<i64> = kelas_ids.into_iter().collect();
            let ph = vec!["?"; kids.len()].join(",");
            let sql = format!(
                "SELECT murid_id FROM murid WHERE kelas_madin_id IN ({ph}) OR kelas_madin_2_id IN ({ph})"
            );
            let mut q = sqlx::query_scalar::<_, i64>(&sql);
            for k in &kids {
                q = q.bind(*k);
            }
            for k in &kids {
                q = q.bind(*k);
            }
            for id in q.fetch_all(pool).await? {
                allowed.insert(id);
            }
        }
        "quran" => {
            let primary = sqlx::query(
                "SELECT id, guru_id, hari,
                        CAST(jam_mulai AS CHAR) AS jam_mulai,
                        CAST(jam_selesai AS CHAR) AS jam_selesai,
                        kelas_quran_id
                 FROM jadwal_quran WHERE id = ? LIMIT 1",
            )
            .bind(jadwal_id)
            .fetch_optional(pool)
            .await?;

            let Some(p) = primary else {
                return Ok(allowed);
            };
            let guru_id: i64 = try_opt_i64(&p, "guru_id").unwrap_or(0);
            let hari: String = p.try_get("hari").unwrap_or_default();
            let jam_mulai: String = p.try_get("jam_mulai").unwrap_or_default();
            let jam_selesai: String = p.try_get("jam_selesai").unwrap_or_default();

            let mut kelas_ids: HashSet<i64> = HashSet::new();
            if let Some(kid) = try_opt_i64(&p, "kelas_quran_id") {
                kelas_ids.insert(kid);
            }

            let comb_rows = sqlx::query(
                "SELECT DISTINCT kelas_quran_id FROM jadwal_quran
                 WHERE (guru_id = ? OR id = ?) AND hari = ? AND jam_mulai = ? AND jam_selesai = ?",
            )
            .bind(guru_id)
            .bind(jadwal_id)
            .bind(&hari)
            .bind(&jam_mulai)
            .bind(&jam_selesai)
            .fetch_all(pool)
            .await?;

            for r in comb_rows {
                if let Some(kid) = try_opt_i64(&r, "kelas_quran_id") {
                    kelas_ids.insert(kid);
                }
            }

            if kelas_ids.is_empty() {
                return Ok(allowed);
            }

            let kids: Vec<i64> = kelas_ids.into_iter().collect();
            let ph = vec!["?"; kids.len()].join(",");
            let sql = format!("SELECT murid_id FROM murid WHERE kelas_quran_id IN ({ph})");
            let mut q = sqlx::query_scalar::<_, i64>(&sql);
            for k in &kids {
                q = q.bind(*k);
            }
            for id in q.fetch_all(pool).await? {
                allowed.insert(id);
            }
        }
        "kegiatan" => {
            let kamar_id: Option<i64> = sqlx::query_scalar(
                "SELECT kamar_id FROM jadwal_kegiatan WHERE kegiatan_id = ? LIMIT 1",
            )
            .bind(jadwal_id)
            .fetch_optional(pool)
            .await?
            .flatten();

            if let Some(kid) = kamar_id {
                let ids: Vec<i64> =
                    sqlx::query_scalar("SELECT murid_id FROM murid WHERE kamar_id = ?")
                        .bind(kid)
                        .fetch_all(pool)
                        .await?;
                for id in ids {
                    allowed.insert(id);
                }
            }
        }
        _ => {}
    }

    Ok(allowed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn matches_closest_face_within_threshold() {
        let idx = FaceIndex::new();
        let mut d1 = [0.0f32; DESCRIPTOR_DIM];
        d1[0] = 1.0;
        let mut d2 = [0.0f32; DESCRIPTOR_DIM];
        d2[1] = 1.0;

        {
            let mut guard = idx.snapshot.write().await;
            *guard = Arc::new(FaceSnapshot {
                entries: vec![
                    FaceEntry {
                        murid_id: 101,
                        nama: "Ahmad".to_string(),
                        nis: Some("2026001".to_string()),
                        jenis_kelamin: Some("L".to_string()),
                        kelas_madin_id: Some(1),
                        kelas_madin_2_id: None,
                        kelas_quran_id: None,
                        kamar_id: Some(5),
                        descriptor: d1,
                    },
                    FaceEntry {
                        murid_id: 102,
                        nama: "Zaid".to_string(),
                        nis: Some("2026002".to_string()),
                        jenis_kelamin: Some("L".to_string()),
                        kelas_madin_id: Some(2),
                        kelas_madin_2_id: None,
                        kelas_quran_id: None,
                        kamar_id: Some(6),
                        descriptor: d2,
                    },
                ],
                loaded_at: Some("test".to_string()),
            });
        }

        let mut probe = [0.0f32; DESCRIPTOR_DIM];
        probe[0] = 0.92;
        probe[1] = 0.05;

        let res = idx
            .match_descriptor(&probe, DEFAULT_THRESHOLD, &FaceScopeFilter::default())
            .await;
        assert!(res.matched);
        assert_eq!(res.hit.as_ref().map(|h| h.murid_id), Some(101));

        // Scope filter kelas 2 harus menolak murid kelas 1
        let scoped = FaceScopeFilter {
            kelas_madin_id: Some(2),
            ..Default::default()
        };
        let res_scoped = idx
            .match_descriptor(&probe, DEFAULT_THRESHOLD, &scoped)
            .await;
        assert!(!res_scoped.matched);
    }
}
