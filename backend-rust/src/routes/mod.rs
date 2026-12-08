pub mod devices;
pub mod face;
pub mod health;
pub mod panggilan_stream;
pub mod tts;
pub mod well_known;

use axum::extract::State;
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{Value, json};

use crate::error::AppError;
use crate::state::AppState;
use crate::workers::auto_alpha;

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(health::health_handler))
        .route("/api/tts", get(tts::tts_handler))
        .route("/api/face/status", get(face::face_status_handler))
        .route("/api/face/match", post(face::face_match_handler))
        .route(
            "/api/internal/face/reload",
            post(face::internal_face_reload_handler),
        )
        .route(
            "/api/panggilan/stream",
            get(panggilan_stream::sse_stream_handler)
                .post(panggilan_stream::queue_snapshot_handler),
        )
        .route(
            "/api/panggilan/devices",
            get(devices::list_devices_handler)
                .post(devices::heartbeat_device_handler)
                .delete(devices::delete_device_handler),
        )
        .route(
            "/api/internal/panggilan/notify",
            post(panggilan_stream::internal_notify_handler),
        )
        .route(
            "/api/internal/cron/auto-alpha",
            post(manual_auto_alpha_handler),
        )
        .route(
            "/.well-known/assetlinks.json",
            get(well_known::assetlinks_handler),
        )
        .route(
            "/.well-known/apple-app-site-association",
            get(well_known::apple_app_site_association_handler),
        )
        .with_state(state)
}

/// Endpoint internal untuk uji coba / pemicu manual Auto-Alpha (dilindungi `x-cron-secret`).
async fn manual_auto_alpha_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, AppError> {
    panggilan_stream::verify_internal_secret(&state, &headers)?;
    let report = auto_alpha::run_auto_alpha(&state.db).await?;
    Ok(Json(json!({
        "success": true,
        "report": report,
    })))
}
