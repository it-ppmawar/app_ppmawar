use std::env;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub db_host: String,
    pub db_port: u16,
    pub db_user: String,
    pub db_password: String,
    pub db_name: String,
    pub db_max_connections: u32,
    pub next_internal_url: String,
    pub jwt_secret: String,
    pub cron_secret: Option<String>,
    pub enable_cron_workers: bool,
    pub tts_cache_max_bytes: u64,
    pub tts_cache_ttl_secs: u64,
    pub panggilan_poll_interval_ms: u64,
    pub panggilan_stale_seconds: i64,
    pub face_refresh_interval_secs: u64,
    pub android_app_id: String,
    pub android_app_sha256_fingerprints: String,
    pub ios_app_id_prefix: String,
    pub ios_bundle_id: String,
}

impl AppConfig {
    /// Memuat konfigurasi dari `.env` lokal (`backend-rust/.env`), lalu fallback ke
    /// `.env.local` dan `.env` di root workspace Next.js agar konsisten tanpa duplikasi kredensial.
    pub fn from_env() -> Self {
        let candidates = [".env.local", ".env", "../.env.local", "../.env"];
        for path in candidates {
            if Path::new(path).exists() {
                let _ = dotenvy::from_filename(path);
            }
        }

        let next_internal_url = env::var("NEXT_INTERNAL_URL")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| {
                let next_port = env_string("PORT", "3001");
                format!("http://127.0.0.1:{next_port}")
            });

        Self {
            host: env_string("RUST_HOST", "127.0.0.1"),
            port: env_parse("RUST_PORT", 4000),
            db_host: env_string("DB_HOST", "127.0.0.1"),
            db_port: env_parse("DB_PORT", 3306),
            db_user: env_string("DB_USER", "root"),
            db_password: env::var("DB_PASSWORD").unwrap_or_default(),
            db_name: env_string("DB_NAME", "ppmawaro_app_ppma"),
            db_max_connections: env_parse("DB_MAX_CONNECTIONS", 10).clamp(2, 50),
            next_internal_url,
            jwt_secret: env_string("JWT_SECRET", "supersecret_jwt_key_absensi_123"),
            cron_secret: env::var("CRON_SECRET")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            enable_cron_workers: env_bool("ENABLE_CRON_WORKERS", false),
            tts_cache_max_bytes: env_parse("TTS_CACHE_MAX_BYTES", 32 * 1024 * 1024),
            tts_cache_ttl_secs: env_parse("TTS_CACHE_TTL_SECS", 86_400),
            panggilan_poll_interval_ms: env_parse("PANGGILAN_POLL_INTERVAL_MS", 1500)
                .clamp(300, 10_000),
            panggilan_stale_seconds: env_parse("PANGGILAN_STALE_SECONDS", 90).clamp(30, 600),
            face_refresh_interval_secs: env_parse("FACE_REFRESH_INTERVAL_SECS", 300)
                .clamp(30, 3600),
            android_app_id: env_string("ANDROID_APP_ID", ""),
            android_app_sha256_fingerprints: env_string("ANDROID_APP_SHA256_CERT_FINGERPRINTS", ""),
            ios_app_id_prefix: env_string("IOS_APP_ID_PREFIX", ""),
            ios_bundle_id: env_string("IOS_BUNDLE_ID", ""),
        }
    }

    pub fn bind_addr(&self) -> String {
        format!("{}:{}", self.host, self.port)
    }
}

fn env_string(key: &str, default: &str) -> String {
    env::var(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| default.to_string())
}

fn env_parse<T: std::str::FromStr>(key: &str, default: T) -> T {
    env::var(key)
        .ok()
        .and_then(|v| v.trim().parse::<T>().ok())
        .unwrap_or(default)
}

fn env_bool(key: &str, default: bool) -> bool {
    match env::var(key) {
        Ok(v) => matches!(
            v.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        ),
        Err(_) => default,
    }
}
