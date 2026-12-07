use std::collections::HashMap;

use chrono::{DateTime, NaiveDateTime, Utc};
use sqlx::{MySqlPool, Row};

/// Mengecek jadwal sinkronisasi otomatis santri (02:00 WIB) dan memanggil endpoint lokal
/// `/api/sync/murid` apabila sudah jatuh tempo (harian / mingguan / bulanan).
pub async fn run_sync_santri_check(
    pool: &MySqlPool,
    http_client: &reqwest::Client,
    next_internal_url: &str,
) {
    tracing::info!("Memulai pengecekan sinkronisasi otomatis data santri...");

    let rows = match sqlx::query(
        "SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis
         WHERE nama_pengaturan IN ('rutinitas_sinkronisasi', 'terakhir_sinkronisasi')",
    )
    .fetch_all(pool)
    .await
    {
        Ok(r) => r,
        Err(err) => {
            tracing::error!(error = %err, "Gagal membaca pengaturan sinkronisasi santri");
            return;
        }
    };

    let mut settings: HashMap<String, String> = HashMap::new();
    for row in rows {
        if let (Ok(k), Ok(Some(v))) = (
            row.try_get::<String, _>("nama_pengaturan"),
            row.try_get::<Option<String>, _>("nilai"),
        ) {
            settings.insert(k, v);
        }
    }

    let rutinitas = settings
        .get("rutinitas_sinkronisasi")
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "manual".to_string());

    if rutinitas == "manual" {
        tracing::info!("Rutinitas sinkronisasi diset MANUAL; dilewati.");
        return;
    }

    let terakhir_dt = settings
        .get("terakhir_sinkronisasi")
        .and_then(|raw| parse_timestamp_utc(raw));

    let is_due = match terakhir_dt {
        None => true,
        Some(last) => {
            let diff_days = (Utc::now() - last).num_seconds() as f64 / 86_400.0;
            (rutinitas == "harian" && diff_days >= 0.9)
                || (rutinitas == "mingguan" && diff_days >= 6.9)
                || (rutinitas == "bulanan" && diff_days >= 29.9)
        }
    };

    if !is_due {
        tracing::info!(rutinitas = %rutinitas, "Belum waktunya sinkronisasi otomatis santri.");
        return;
    }

    let base = next_internal_url.trim_end_matches('/');
    let url = format!("{base}/api/sync/murid");
    tracing::info!(rutinitas = %rutinitas, url = %url, "Memicu sinkronisasi otomatis santri...");

    match http_client.get(&url).send().await {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            tracing::info!(status = %status, body = %text, "Sinkronisasi otomatis santri selesai");
        }
        Err(err) => {
            tracing::error!(error = %err, "Error saat menghubungi endpoint sinkronisasi santri");
        }
    }
}

fn parse_timestamp_utc(raw: &str) -> Option<DateTime<Utc>> {
    let trimmed = raw.trim();
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Utc));
    }
    if let Ok(ndt) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
        return Some(DateTime::<Utc>::from_naive_utc_and_offset(ndt, Utc));
    }
    None
}
