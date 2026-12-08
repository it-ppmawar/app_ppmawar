use std::sync::Arc;
use std::time::{Duration, Instant};

use sqlx::MySqlPool;

use crate::config::AppConfig;
use crate::services::face_index::FaceIndex;
use crate::services::panggilan_hub::PanggilanHub;
use crate::services::tts_cache::TtsCache;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<AppConfig>,
    pub db: MySqlPool,
    pub http_client: reqwest::Client,
    pub panggilan_hub: Arc<PanggilanHub>,
    pub face_index: Arc<FaceIndex>,
    pub tts_cache: TtsCache,
    pub started_at: Instant,
}

impl AppState {
    pub fn new(config: AppConfig, db: MySqlPool) -> Result<Self, reqwest::Error> {
        let http_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .pool_idle_timeout(Duration::from_secs(60))
            .build()?;

        let tts_cache = TtsCache::new(config.tts_cache_max_bytes, config.tts_cache_ttl_secs);
        let panggilan_hub = PanggilanHub::new();
        let face_index = FaceIndex::new();

        Ok(Self {
            config: Arc::new(config),
            db,
            http_client,
            panggilan_hub,
            face_index,
            tts_cache,
            started_at: Instant::now(),
        })
    }
}
