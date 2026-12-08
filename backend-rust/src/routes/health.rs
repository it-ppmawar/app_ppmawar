use axum::Json;
use axum::extract::State;
use serde_json::{Value, json};

use crate::db::check_db_health;
use crate::state::AppState;

pub async fn health_handler(State(state): State<AppState>) -> Json<Value> {
    let db_connected = check_db_health(&state.db).await;
    let active_sse_clients = state.panggilan_hub.active_client_count().await;
    let face_stats = state.face_index.stats().await;
    let tts_stats = state.tts_cache.stats();

    let rss_bytes = memory_stats::memory_stats()
        .map(|m| m.physical_mem as u64)
        .unwrap_or(0);
    let rss_mb = (rss_bytes as f64 / (1024.0 * 1024.0) * 100.0).round() / 100.0;

    Json(json!({
        "status": if db_connected { "ok" } else { "degraded" },
        "service": "ppmawar-rust",
        "version": env!("CARGO_PKG_VERSION"),
        "platform": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "uptimeSeconds": state.started_at.elapsed().as_secs(),
        "database": {
            "connected": db_connected,
            "poolSize": state.db.size(),
            "poolIdle": state.db.num_idle(),
        },
        "memoryUsageMB": {
            "rss": rss_mb,
            "rssBytes": rss_bytes,
        },
        "realtime": {
            "activeSseClients": active_sse_clients,
            "dispatchedTotal": state.panggilan_hub.dispatched_total(),
            "dbPollCyclesTotal": state.panggilan_hub.db_cycles_total(),
        },
        "ttsCache": tts_stats,
        "faceIndex": face_stats,
        "cronWorkersEnabled": state.config.enable_cron_workers,
    }))
}
