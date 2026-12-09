use std::convert::Infallible;
use std::time::Duration;

use axum::Json;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, header};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use chrono::{NaiveDateTime, Utc};
use futures_util::stream;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::Row;

use crate::error::AppError;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct StreamQuery {
    pub asrama: Option<String>,
    pub device_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct QueueQueryBody {
    pub asrama: Option<String>,
}

#[derive(Debug, Serialize)]
struct PendingQueueRow {
    id: i64,
    santri_nama: String,
    nama_kamar: Option<String>,
    nama_asrama: Option<String>,
    tujuan: Option<String>,
    created_at: Option<String>,
}

/// GET /api/panggilan/stream — SSE real-time untuk perangkat TOA per asrama.
/// Menggunakan 1 shared dispatcher hub (O(1) query DB) dan bounded channel per klien.
pub async fn sse_stream_handler(
    State(state): State<AppState>,
    Query(query): Query<StreamQuery>,
) -> Response {
    let asrama_clean = query
        .asrama
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let device_id = query
        .device_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("device_{}", Utc::now().timestamp_millis()));

    let (rx, guard) = state
        .panggilan_hub
        .subscribe(device_id.clone(), asrama_clean.clone())
        .await;

    let connected_payload = json!({
        "connected": true,
        "asrama": asrama_clean.as_deref().unwrap_or("semua"),
        "device_id": device_id,
        "server_time": Utc::now().to_rfc3339(),
    })
    .to_string();

    let initial_event = stream::once(async move {
        Ok::<Event, Infallible>(Event::default().event("connected").data(connected_payload))
    });

    // Guard RAII dipindahkan ke dalam unfold state agar otomatis drop & unsubscribe saat klien putus.
    let live_events = stream::unfold((rx, guard), |(mut rx, guard)| async move {
        rx.recv().await.map(|ev| {
            let sse_ev =
                Ok::<Event, Infallible>(Event::default().event("panggilan").data(ev.payload_json));
            (sse_ev, (rx, guard))
        })
    });

    let combined = futures_util::StreamExt::chain(initial_event, live_events);

    let sse = Sse::new(combined).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(12))
            .text("heartbeat"),
    );

    let mut response = sse.into_response();
    let headers = response.headers_mut();
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-cache, no-store, no-transform"),
    );
    headers.insert(
        HeaderName::from_static("x-accel-buffering"),
        HeaderValue::from_static("no"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
}

/// POST /api/panggilan/stream — inspeksi antrean panggilan pending per asrama (parity dengan Next.js).
pub async fn queue_snapshot_handler(
    State(state): State<AppState>,
    Json(body): Json<QueueQueryBody>,
) -> Result<Json<Value>, AppError> {
    let asrama_clean = body
        .asrama
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let rows = match &asrama_clean {
        Some(asrama) => {
            sqlx::query(
                "SELECT id, santri_nama, nama_kamar, nama_asrama, tujuan, created_at
                 FROM panggilan_santri
                 WHERE status = 'pending'
                   AND (nama_asrama = ? OR nama_asrama IS NULL OR nama_asrama = '')
                 ORDER BY id ASC",
            )
            .bind(asrama)
            .fetch_all(&state.db)
            .await?
        }
        None => {
            sqlx::query(
                "SELECT id, santri_nama, nama_kamar, nama_asrama, tujuan, created_at
                 FROM panggilan_santri
                 WHERE status = 'pending'
                 ORDER BY id ASC",
            )
            .fetch_all(&state.db)
            .await?
        }
    };

    let mut queue = Vec::with_capacity(rows.len());
    for row in rows {
        let created_at = row
            .try_get::<Option<NaiveDateTime>, _>("created_at")
            .ok()
            .flatten()
            .map(|dt| dt.format("%Y-%m-%dT%H:%M:%S").to_string());

        queue.push(PendingQueueRow {
            id: row.try_get("id").unwrap_or(0),
            santri_nama: row.try_get("santri_nama").unwrap_or_default(),
            nama_kamar: row.try_get("nama_kamar").ok().flatten(),
            nama_asrama: row.try_get("nama_asrama").ok().flatten(),
            tujuan: row.try_get("tujuan").ok().flatten(),
            created_at,
        });
    }

    let count = queue.len();
    Ok(Json(json!({
        "success": true,
        "queue": queue,
        "count": count,
    })))
}

/// POST /api/internal/panggilan/notify — webhook internal opsional agar Next.js `POST /api/panggilan`
/// bisa membangunkan dispatcher Rust dalam <1 ms setelah INSERT ke MySQL.
pub async fn internal_notify_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, AppError> {
    verify_internal_secret(&state, &headers)?;
    state.panggilan_hub.notify_new_call();
    Ok(Json(json!({
        "success": true,
        "notified": true,
    })))
}

pub fn verify_internal_secret(state: &AppState, headers: &HeaderMap) -> Result<(), AppError> {
    if let Some(expected) = &state.config.cron_secret {
        let provided = headers
            .get("x-cron-secret")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        if provided != expected {
            return Err(AppError::Unauthorized(
                "Invalid internal secret".to_string(),
            ));
        }
    }
    Ok(())
}
