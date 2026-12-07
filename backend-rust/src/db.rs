use std::time::Duration;

use sqlx::MySqlPool;
use sqlx::mysql::{MySqlConnectOptions, MySqlPoolOptions};

use crate::config::AppConfig;

pub fn create_pool(cfg: &AppConfig) -> MySqlPool {
    // Gunakan ConnectOptions (bukan string URL manual) agar karakter khusus pada password MySQL aman.
    let options = MySqlConnectOptions::new()
        .host(&cfg.db_host)
        .port(cfg.db_port)
        .username(&cfg.db_user)
        .password(&cfg.db_password)
        .database(&cfg.db_name)
        .charset("utf8mb4");

    // connect_lazy agar server tetap bisa boot untuk /api/health & /api/tts meski DB sedang restart;
    // setiap query otomatis mencoba koneksi dan /api/health melaporkan status koneksi DB secara jujur.
    MySqlPoolOptions::new()
        .max_connections(cfg.db_max_connections)
        .min_connections(1)
        .acquire_timeout(Duration::from_secs(15))
        .idle_timeout(Duration::from_secs(60))
        .test_before_acquire(true)
        .connect_lazy_with(options)
}

pub async fn check_db_health(pool: &MySqlPool) -> bool {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(pool)
        .await
        .is_ok()
}
