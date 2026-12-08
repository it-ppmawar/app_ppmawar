#![deny(clippy::unwrap_used, clippy::expect_used)]

mod auth;
mod config;
mod db;
mod error;
mod routes;
mod services;
mod state;
mod workers;

use std::sync::Arc;
use std::time::Duration;

use tokio::net::TcpListener;
use tower_http::compression::CompressionLayer;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;

use crate::config::AppConfig;
use crate::state::AppState;

#[tokio::main]
async fn main() {
    let config = AppConfig::from_env();

    let env_filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("ppmawar_rust=info,tower_http=info"));
    tracing_subscriber::fmt().with_env_filter(env_filter).init();

    let pool = db::create_pool(&config);
    let poll_interval = Duration::from_millis(config.panggilan_poll_interval_ms);
    let stale_seconds = config.panggilan_stale_seconds;
    let face_refresh_interval = Duration::from_secs(config.face_refresh_interval_secs);
    let bind_addr = config.bind_addr();

    let state = match AppState::new(config, pool.clone()) {
        Ok(s) => s,
        Err(err) => {
            tracing::error!(error = %err, "Gagal menginisialisasi HTTP client / AppState");
            std::process::exit(1);
        }
    };

    // Jalankan 1 dispatcher terpusat O(1) untuk seluruh klien SSE TOA
    Arc::clone(&state.panggilan_hub).spawn_dispatcher(pool.clone(), poll_interval, stale_seconds);

    // Muat & segarkan FaceIndex 128-d di RAM secara berkala
    Arc::clone(&state.face_index).spawn_periodic_refresh(pool, face_refresh_interval);

    // Jalankan cron worker (opt-in via ENABLE_CRON_WORKERS=true)
    workers::spawn_cron_workers(state.clone());

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = routes::build_router(state)
        .layer(CompressionLayer::new())
        .layer(cors)
        .layer(TraceLayer::new_for_http());

    let listener = match TcpListener::bind(&bind_addr).await {
        Ok(l) => l,
        Err(err) => {
            tracing::error!(addr = %bind_addr, error = %err, "Gagal bind TCP listener");
            std::process::exit(1);
        }
    };

    tracing::info!(
        addr = %bind_addr,
        "ppmawar-rust (Fase 0 + Fase 1) siap melayani request"
    );

    if let Err(err) = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
    {
        tracing::error!(error = %err, "Server berhenti dengan error");
        std::process::exit(1);
    }

    tracing::info!("Server ppmawar-rust berhenti dengan aman (graceful shutdown)");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(err) = tokio::signal::ctrl_c().await {
            tracing::error!(error = %err, "Gagal memasang handler Ctrl+C");
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut sig) => {
                sig.recv().await;
            }
            Err(err) => {
                tracing::error!(error = %err, "Gagal memasang handler SIGTERM");
                std::future::pending::<()>().await;
            }
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
