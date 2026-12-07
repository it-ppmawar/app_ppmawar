use axum::Json;
use axum::extract::State;
use axum::http::HeaderMap;
use chrono::{NaiveDateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{MySqlPool, Row};

use crate::error::AppError;
use crate::state::AppState;

#[derive(Debug, Serialize)]
pub struct DeviceItem {
    pub device_id: String,
    pub nama_asrama: Option<String>,
    pub last_seen: Option<String>,
    pub user_agent: Option<String>,
    pub detik_sejak_terakhir: i64,
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct HeartbeatBody {
    pub device_id: Option<String>,
    pub nama_asrama: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct DeleteDeviceBody {
    pub device_id: Option<String>,
}

/// Pastikan tabel `panggilan_devices` tersedia (dipanggil sekali saat boot / on-demand).
pub async fn ensure_devices_table(pool: &MySqlPool) -> Result<(), sqlx::Error> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS panggilan_devices (
            device_id VARCHAR(100) PRIMARY KEY,
            nama_asrama VARCHAR(100),
            last_seen DATETIME NOT NULL,
            user_agent VARCHAR(300),
            ip_address VARCHAR(45),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_asrama (nama_asrama),
            INDEX idx_last_seen (last_seen)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// GET /api/panggilan/devices — daftar 1 perangkat terbaik per asrama.
pub async fn list_devices_handler(State(state): State<AppState>) -> Result<Json<Value>, AppError> {
    ensure_devices_table(&state.db).await?;

    // Cleanup otomatis perangkat tidak aktif > 24 jam
    let _ = sqlx::query(
        "DELETE FROM panggilan_devices WHERE last_seen < DATE_SUB(NOW(), INTERVAL 24 HOUR)",
    )
    .execute(&state.db)
    .await;

    let rows = sqlx::query(
        "SELECT
            d.device_id,
            d.nama_asrama,
            d.last_seen,
            d.user_agent,
            TIMESTAMPDIFF(SECOND, d.last_seen, NOW()) as detik_sejak_terakhir,
            CASE
                WHEN TIMESTAMPDIFF(SECOND, d.last_seen, NOW()) <= 60 THEN 'online'
                WHEN TIMESTAMPDIFF(SECOND, d.last_seen, NOW()) <= 300 THEN 'idle'
                ELSE 'offline'
            END as status
         FROM panggilan_devices d
         INNER JOIN (
            SELECT
                COALESCE(nama_asrama, '__umum__') as asrama_key,
                MAX(last_seen) as max_seen
            FROM panggilan_devices
            GROUP BY COALESCE(nama_asrama, '__umum__')
         ) best
            ON COALESCE(d.nama_asrama, '__umum__') = best.asrama_key
           AND d.last_seen = best.max_seen
         ORDER BY
            CASE
                WHEN TIMESTAMPDIFF(SECOND, d.last_seen, NOW()) <= 60 THEN 1
                WHEN TIMESTAMPDIFF(SECOND, d.last_seen, NOW()) <= 300 THEN 2
                ELSE 3
            END ASC,
            d.nama_asrama ASC",
    )
    .fetch_all(&state.db)
    .await?;

    let mut data = Vec::with_capacity(rows.len());
    for row in rows {
        let last_seen = row
            .try_get::<Option<NaiveDateTime>, _>("last_seen")
            .ok()
            .flatten()
            .map(|dt| dt.format("%Y-%m-%dT%H:%M:%S").to_string());

        data.push(DeviceItem {
            device_id: row.try_get("device_id").unwrap_or_default(),
            nama_asrama: row.try_get("nama_asrama").ok().flatten(),
            last_seen,
            user_agent: row.try_get("user_agent").ok().flatten(),
            detik_sejak_terakhir: row.try_get::<i64, _>("detik_sejak_terakhir").unwrap_or(0),
            status: row
                .try_get::<String, _>("status")
                .unwrap_or_else(|_| "offline".to_string()),
        });
    }

    Ok(Json(json!({
        "success": true,
        "data": data,
    })))
}

/// POST /api/panggilan/devices — heartbeat dari perangkat TOA (tiap 30 detik).
pub async fn heartbeat_device_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<HeartbeatBody>,
) -> Result<Json<Value>, AppError> {
    ensure_devices_table(&state.db).await?;

    let device_id = body
        .device_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::BadRequest("device_id diperlukan".to_string()))?;

    let nama_asrama = body
        .nama_asrama
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let user_agent: String = headers
        .get("user-agent")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .chars()
        .take(300)
        .collect();

    let ip = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "127.0.0.1".to_string());

    sqlx::query(
        "INSERT INTO panggilan_devices (device_id, nama_asrama, last_seen, user_agent, ip_address)
         VALUES (?, ?, NOW(), ?, ?)
         ON DUPLICATE KEY UPDATE
            nama_asrama = VALUES(nama_asrama),
            last_seen = NOW(),
            user_agent = VALUES(user_agent),
            ip_address = VALUES(ip_address)",
    )
    .bind(&device_id)
    .bind(&nama_asrama)
    .bind(&user_agent)
    .bind(&ip)
    .execute(&state.db)
    .await?;

    let pending: i64 = match &nama_asrama {
        Some(asrama) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM panggilan_santri WHERE status = 'pending' AND nama_asrama = ?",
        )
        .bind(asrama)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0),
        None => {
            sqlx::query_scalar("SELECT COUNT(*) FROM panggilan_santri WHERE status = 'pending'")
                .fetch_one(&state.db)
                .await
                .unwrap_or(0)
        }
    };

    Ok(Json(json!({
        "success": true,
        "pong": true,
        "server_time": Utc::now().to_rfc3339(),
        "pending_queue": pending,
    })))
}

/// DELETE /api/panggilan/devices — hapus perangkat dari daftar monitoring.
pub async fn delete_device_handler(
    State(state): State<AppState>,
    Json(body): Json<DeleteDeviceBody>,
) -> Result<Json<Value>, AppError> {
    let device_id = body
        .device_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::BadRequest("device_id diperlukan".to_string()))?;

    sqlx::query("DELETE FROM panggilan_devices WHERE device_id = ?")
        .bind(&device_id)
        .execute(&state.db)
        .await?;

    Ok(Json(json!({ "success": true })))
}
