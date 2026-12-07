pub mod auto_alpha;
pub mod sync_santri;

use std::time::Duration;

use chrono::{Timelike, Utc};
use chrono_tz::Asia::Jakarta;

use crate::state::AppState;

/// Scheduler ringan berbasis zona waktu `Asia/Jakarta` (WIB).
/// Berjalan opt-in hanya saat `ENABLE_CRON_WORKERS=true` agar tidak pernah bentrok
/// dengan cron bawaan `server.js` selama masa transisi paralel.
pub fn spawn_cron_workers(state: AppState) {
    if !state.config.enable_cron_workers {
        tracing::info!(
            "Cron worker Rust dalam mode STANDBY (ENABLE_CRON_WORKERS=false) agar tidak bentrok dengan server.js"
        );
        return;
    }

    tracing::info!("Cron worker Rust AKTIF (Auto-Alpha 23:00 WIB & Sync Santri 02:00 WIB)");

    tokio::spawn(async move {
        let mut last_auto_alpha_date = String::new();
        let mut last_sync_date = String::new();

        loop {
            let now_wib = Utc::now().with_timezone(&Jakarta);
            let today = now_wib.format("%Y-%m-%d").to_string();
            let hour = now_wib.hour();
            let minute = now_wib.minute();

            // 23:00 WIB -> Auto-Alpha Guru & Santri
            if hour == 23 && minute == 0 && last_auto_alpha_date != today {
                last_auto_alpha_date = today.clone();
                if let Err(err) = auto_alpha::run_auto_alpha(&state.db).await {
                    tracing::error!(error = %err, "Cron Auto-Alpha gagal");
                }
            }

            // 02:00 WIB -> Sinkronisasi otomatis data santri
            if hour == 2 && minute == 0 && last_sync_date != today {
                last_sync_date = today;
                sync_santri::run_sync_santri_check(
                    &state.db,
                    &state.http_client,
                    &state.config.next_internal_url,
                )
                .await;
            }

            tokio::time::sleep(Duration::from_secs(20)).await;
        }
    });
}
