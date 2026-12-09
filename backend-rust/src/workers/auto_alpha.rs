use std::collections::HashMap;
use std::time::Instant;

use chrono::{Datelike, NaiveTime, Timelike, Utc, Weekday};
use chrono_tz::Asia::Jakarta;
use serde::Serialize;
use sqlx::{MySql, MySqlPool, QueryBuilder, Row, Transaction};

const BATCH_INSERT_CHUNK_SIZE: usize = 200;

#[derive(Debug, Clone, Serialize)]
pub struct AutoAlphaReport {
    pub skipped_holiday: bool,
    pub date_wib: String,
    pub day_wib: String,
    pub total_guru_alpha: u64,
    pub total_santri_alpha: u64,
    pub elapsed_ms: u128,
}

/// Menjalankan rutinitas Auto-Alpha Guru & Santri (jadwal Madin, Quran, Kegiatan)
/// dengan *batch multi-row INSERT IGNORE* agar tidak menembak ratusan query satu per satu.
pub async fn run_auto_alpha(pool: &MySqlPool) -> Result<AutoAlphaReport, sqlx::Error> {
    let started = Instant::now();

    let now_wib = Utc::now().with_timezone(&Jakarta);
    let today_str = now_wib.format("%Y-%m-%d").to_string();
    let now_time = now_wib.format("%H:%M:%S").to_string();
    let now_secs = i64::from(now_wib.hour()) * 3600
        + i64::from(now_wib.minute()) * 60
        + i64::from(now_wib.second());
    let hari_db = weekday_to_hari_db(now_wib.weekday());

    let setting_rows = sqlx::query(
        "SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis
         WHERE nama_pengaturan IN (
            'waktu_tenggang_absensi', 'absensi_otomatis_guru',
            'absensi_otomatis_madin', 'absensi_otomatis_quran', 'absensi_otomatis_kegiatan',
            'absensi_otomatis_santri', 'absensi_otomatis_santri_madin',
            'absensi_otomatis_santri_quran', 'absensi_otomatis_santri_kegiatan', 'mode_libur'
         )",
    )
    .fetch_all(pool)
    .await?;

    let mut settings: HashMap<String, String> = HashMap::new();
    for row in setting_rows {
        if let (Ok(k), Ok(Some(v))) = (
            row.try_get::<String, _>("nama_pengaturan"),
            row.try_get::<Option<String>, _>("nilai"),
        ) {
            settings.insert(k, v);
        }
    }

    if is_truthy(settings.get("mode_libur")) {
        return Ok(AutoAlphaReport {
            skipped_holiday: true,
            date_wib: today_str,
            day_wib: hari_db.to_string(),
            total_guru_alpha: 0,
            total_santri_alpha: 0,
            elapsed_ms: started.elapsed().as_millis(),
        });
    }

    let waktu_tenggang_jam = settings
        .get("waktu_tenggang_absensi")
        .and_then(|v| v.trim().parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v >= 0.0)
        .unwrap_or(2.0);
    let tenggang_secs = (waktu_tenggang_jam * 3600.0).round() as i64;

    let is_guru_master = is_enabled_default_true(settings.get("absensi_otomatis_guru"));
    let is_madin =
        is_guru_master && is_enabled_default_true(settings.get("absensi_otomatis_madin"));
    let is_quran =
        is_guru_master && is_enabled_default_true(settings.get("absensi_otomatis_quran"));
    let is_kegiatan =
        is_guru_master && is_enabled_default_true(settings.get("absensi_otomatis_kegiatan"));

    let is_santri_master = is_truthy(settings.get("absensi_otomatis_santri"));
    let is_santri_madin =
        is_santri_master && is_truthy(settings.get("absensi_otomatis_santri_madin"));
    let is_santri_quran =
        is_santri_master && is_truthy(settings.get("absensi_otomatis_santri_quran"));
    let is_santri_kegiatan =
        is_santri_master && is_truthy(settings.get("absensi_otomatis_santri_kegiatan"));

    let mut total_santri: u64 = 0;
    let mut total_guru: u64 = 0;

    let waktu_col_type: Option<String> = sqlx::query(
        "SELECT CAST(DATA_TYPE AS CHAR) AS col_type
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'absensi_guru'
           AND COLUMN_NAME = 'waktu_absensi'
         LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
    .and_then(|r| {
        r.try_get::<String, _>("col_type").ok().or_else(|| {
            r.try_get::<Vec<u8>, _>("col_type")
                .ok()
                .map(|b| String::from_utf8_lossy(&b).into_owned())
        })
    });
    let waktu_absensi_val =
        resolve_waktu_absensi_val(waktu_col_type.as_deref(), &today_str, &now_time);

    let unique_day_cnt: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'absensi_guru'
           AND INDEX_NAME = 'unique_guru_tanggal'
           AND NON_UNIQUE = 0",
    )
    .fetch_one(pool)
    .await
    .unwrap_or(0);
    let has_unique_day = unique_day_cnt > 0;

    let madin_ctx = GuruSyncCtx {
        sched_col: "jadwal_madin_id",
        hadir_ket: "Mengajar Kelas (Tersinkronisasi)",
        today_str: &today_str,
        waktu_absensi_val: &waktu_absensi_val,
        has_unique_day,
        allow_auto_alpha: is_madin,
    };
    let quran_ctx = GuruSyncCtx {
        sched_col: "jadwal_quran_id",
        hadir_ket: "Mengajar Al-Quran (Tersinkronisasi)",
        today_str: &today_str,
        waktu_absensi_val: &waktu_absensi_val,
        has_unique_day,
        allow_auto_alpha: is_quran,
    };
    let kegiatan_ctx = GuruSyncCtx {
        sched_col: "kegiatan_id",
        hadir_ket: "Mendampingi Kegiatan (Tersinkronisasi)",
        today_str: &today_str,
        waktu_absensi_val: &waktu_absensi_val,
        has_unique_day,
        allow_auto_alpha: is_kegiatan,
    };

    let mut tx = pool.begin().await?;

    // ===== 1. JADWAL MADIN =====
    let madin_rows = sqlx::query(
        "SELECT j.jadwal_id, j.jam_selesai, j.kelas_madin_id, j.guru_id
         FROM jadwal_madin j
         JOIN kelas_madin km ON j.kelas_madin_id = km.kelas_id
         WHERE j.hari = ?",
    )
    .bind(hari_db)
    .fetch_all(&mut *tx)
    .await?;

    for jadwal in madin_rows {
        let jadwal_id: i64 = jadwal.try_get("jadwal_id").unwrap_or(0);
        let kelas_madin_id: i64 = jadwal.try_get("kelas_madin_id").unwrap_or(0);
        let guru_id: Option<i64> = jadwal.try_get("guru_id").ok().flatten();
        let jam_selesai_secs = extract_time_secs(&jadwal, "jam_selesai");

        if now_secs <= jam_selesai_secs + tenggang_secs {
            continue;
        }

        let existing_cnt: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM absensi WHERE jadwal_madin_id = ? AND tanggal = ?",
        )
        .bind(jadwal_id)
        .bind(&today_str)
        .fetch_one(&mut *tx)
        .await?;
        let is_class_taught = existing_cnt > 0;

        if let Some(gid) = guru_id {
            total_guru +=
                sync_guru_attendance(&mut tx, &madin_ctx, gid, jadwal_id, is_class_taught).await?;
        }

        if !is_class_taught && is_santri_madin {
            let santri_ids: Vec<i64> = sqlx::query_scalar(
                "SELECT murid_id FROM murid WHERE kelas_madin_id = ? OR kelas_madin_2_id = ?",
            )
            .bind(kelas_madin_id)
            .bind(kelas_madin_id)
            .fetch_all(&mut *tx)
            .await?;

            total_santri += batch_insert_alpha(
                &mut tx,
                "absensi",
                "jadwal_madin_id",
                jadwal_id,
                &santri_ids,
                &today_str,
            )
            .await?;
        }
    }

    // ===== 2. JADWAL QURAN =====
    let quran_rows = sqlx::query(
        "SELECT j.id as jadwal_id, j.jam_selesai, j.kelas_quran_id, j.guru_id
         FROM jadwal_quran j
         JOIN kelas_quran kq ON j.kelas_quran_id = kq.id
         WHERE j.hari = ?",
    )
    .bind(hari_db)
    .fetch_all(&mut *tx)
    .await?;

    for jadwal in quran_rows {
        let jadwal_id: i64 = jadwal.try_get("jadwal_id").unwrap_or(0);
        let kelas_quran_id: i64 = jadwal.try_get("kelas_quran_id").unwrap_or(0);
        let guru_id: Option<i64> = jadwal.try_get("guru_id").ok().flatten();
        let jam_selesai_secs = extract_time_secs(&jadwal, "jam_selesai");

        if now_secs <= jam_selesai_secs + tenggang_secs {
            continue;
        }

        let existing_cnt: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM absensi_quran WHERE jadwal_quran_id = ? AND tanggal = ?",
        )
        .bind(jadwal_id)
        .bind(&today_str)
        .fetch_one(&mut *tx)
        .await?;
        let is_class_taught = existing_cnt > 0;

        if let Some(gid) = guru_id {
            total_guru +=
                sync_guru_attendance(&mut tx, &quran_ctx, gid, jadwal_id, is_class_taught).await?;
        }

        if !is_class_taught && is_santri_quran {
            let santri_ids: Vec<i64> =
                sqlx::query_scalar("SELECT murid_id FROM murid WHERE kelas_quran_id = ?")
                    .bind(kelas_quran_id)
                    .fetch_all(&mut *tx)
                    .await?;

            total_santri += batch_insert_alpha(
                &mut tx,
                "absensi_quran",
                "jadwal_quran_id",
                jadwal_id,
                &santri_ids,
                &today_str,
            )
            .await?;
        }
    }

    // ===== 3. JADWAL KEGIATAN =====
    let kegiatan_rows = sqlx::query(
        "SELECT j.kegiatan_id as jadwal_id, j.jam_selesai, j.kamar_id, j.guru_id
         FROM jadwal_kegiatan j
         JOIN kamar k ON j.kamar_id = k.kamar_id
         WHERE j.hari = ?",
    )
    .bind(hari_db)
    .fetch_all(&mut *tx)
    .await?;

    for jadwal in kegiatan_rows {
        let jadwal_id: i64 = jadwal.try_get("jadwal_id").unwrap_or(0);
        let kamar_id: i64 = jadwal.try_get("kamar_id").unwrap_or(0);
        let guru_id: Option<i64> = jadwal.try_get("guru_id").ok().flatten();
        let jam_selesai_secs = extract_time_secs(&jadwal, "jam_selesai");

        if now_secs <= jam_selesai_secs + tenggang_secs {
            continue;
        }

        let existing_cnt: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM absensi_kegiatan WHERE kegiatan_id = ? AND tanggal = ?",
        )
        .bind(jadwal_id)
        .bind(&today_str)
        .fetch_one(&mut *tx)
        .await?;
        let is_class_taught = existing_cnt > 0;

        if let Some(gid) = guru_id {
            total_guru +=
                sync_guru_attendance(&mut tx, &kegiatan_ctx, gid, jadwal_id, is_class_taught)
                    .await?;
        }

        if !is_class_taught && is_santri_kegiatan {
            let santri_ids: Vec<i64> =
                sqlx::query_scalar("SELECT murid_id FROM murid WHERE kamar_id = ?")
                    .bind(kamar_id)
                    .fetch_all(&mut *tx)
                    .await?;

            total_santri += batch_insert_alpha(
                &mut tx,
                "absensi_kegiatan",
                "kegiatan_id",
                jadwal_id,
                &santri_ids,
                &today_str,
            )
            .await?;
        }
    }

    tx.commit().await?;

    let elapsed_ms = started.elapsed().as_millis();
    tracing::info!(
        date = %today_str,
        day = %hari_db,
        total_santri,
        total_guru,
        elapsed_ms,
        "Auto-Alpha selesai dijalankan (batch mode)"
    );

    Ok(AutoAlphaReport {
        skipped_holiday: false,
        date_wib: today_str,
        day_wib: hari_db.to_string(),
        total_guru_alpha: total_guru,
        total_santri_alpha: total_santri,
        elapsed_ms,
    })
}

struct GuruSyncCtx<'a> {
    sched_col: &'static str,
    hadir_ket: &'static str,
    today_str: &'a str,
    waktu_absensi_val: &'a str,
    has_unique_day: bool,
    allow_auto_alpha: bool,
}

async fn sync_guru_attendance(
    tx: &mut Transaction<'_, MySql>,
    ctx: &GuruSyncCtx<'_>,
    guru_id: i64,
    jadwal_id: i64,
    is_class_taught: bool,
) -> Result<u64, sqlx::Error> {
    let sched_col = ctx.sched_col;
    let existing = if ctx.has_unique_day {
        sqlx::query(
            "SELECT absensi_id, CAST(status AS CHAR) AS status_str
             FROM absensi_guru
             WHERE guru_id = ? AND tanggal = ?
             LIMIT 1",
        )
        .bind(guru_id)
        .bind(ctx.today_str)
        .fetch_optional(&mut **tx)
        .await?
    } else {
        let query = format!(
            "SELECT absensi_id, CAST(status AS CHAR) AS status_str
             FROM absensi_guru
             WHERE guru_id = ? AND tanggal = ?
               AND ({sched_col} = ? OR status IN ('Hadir', 'Izin', 'Sakit'))
             LIMIT 1"
        );
        sqlx::query(&query)
            .bind(guru_id)
            .bind(ctx.today_str)
            .bind(jadwal_id)
            .fetch_optional(&mut **tx)
            .await?
    };

    if let Some(row) = existing {
        let absensi_id: i64 = row.try_get("absensi_id").unwrap_or(0);
        let status_str = row
            .try_get::<String, _>("status_str")
            .ok()
            .or_else(|| {
                row.try_get::<Vec<u8>, _>("status_str")
                    .ok()
                    .map(|b| String::from_utf8_lossy(&b).into_owned())
            })
            .unwrap_or_default();

        if is_class_taught && absensi_id > 0 && status_str.trim().eq_ignore_ascii_case("alpha") {
            let update_sql = format!(
                "UPDATE absensi_guru
                 SET status = 'Hadir', keterangan = ?, is_otomatis = 0, waktu_absensi = ?, {sched_col} = ?
                 WHERE absensi_id = ?"
            );
            sqlx::query(&update_sql)
                .bind(ctx.hadir_ket)
                .bind(ctx.waktu_absensi_val)
                .bind(jadwal_id)
                .bind(absensi_id)
                .execute(&mut **tx)
                .await?;
        }
        return Ok(0);
    }

    if is_class_taught {
        let insert_sql = format!(
            "INSERT IGNORE INTO absensi_guru
                (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, {sched_col})
             VALUES (?, ?, 'Hadir', ?, 0, ?, ?)"
        );
        sqlx::query(&insert_sql)
            .bind(guru_id)
            .bind(ctx.today_str)
            .bind(ctx.hadir_ket)
            .bind(ctx.waktu_absensi_val)
            .bind(jadwal_id)
            .execute(&mut **tx)
            .await?;
        return Ok(0);
    }

    if ctx.allow_auto_alpha {
        let insert_sql = format!(
            "INSERT IGNORE INTO absensi_guru
                (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, {sched_col})
             VALUES (?, ?, 'Alpha', 'Otomatis - Tidak Hadir / Mengabsen', 1, ?, ?)"
        );
        let res = sqlx::query(&insert_sql)
            .bind(guru_id)
            .bind(ctx.today_str)
            .bind(ctx.waktu_absensi_val)
            .bind(jadwal_id)
            .execute(&mut **tx)
            .await?;
        return Ok(res.rows_affected());
    }

    Ok(0)
}

async fn batch_insert_alpha(
    tx: &mut Transaction<'_, MySql>,
    table: &'static str,
    schedule_col: &'static str,
    schedule_id: i64,
    santri_ids: &[i64],
    today_str: &str,
) -> Result<u64, sqlx::Error> {
    if santri_ids.is_empty() {
        return Ok(0);
    }

    let mut inserted_total = 0u64;
    for chunk in santri_ids.chunks(BATCH_INSERT_CHUNK_SIZE) {
        let mut qb: QueryBuilder<MySql> = QueryBuilder::new(format!(
            "INSERT IGNORE INTO {table} ({schedule_col}, murid_id, tanggal, status, keterangan) "
        ));
        qb.push_values(chunk, |mut b, &murid_id| {
            b.push_bind(schedule_id)
                .push_bind(murid_id)
                .push_bind(today_str)
                .push_bind("Alpha")
                .push_bind("Otomatis - Tidak Hadir");
        });

        let result = qb.build().execute(&mut **tx).await?;
        inserted_total += result.rows_affected();
    }

    Ok(inserted_total)
}

fn weekday_to_hari_db(day: Weekday) -> &'static str {
    match day {
        Weekday::Mon => "Senin",
        Weekday::Tue => "Selasa",
        Weekday::Wed => "Rabu",
        Weekday::Thu => "Kamis",
        Weekday::Fri => "Jumat",
        Weekday::Sat => "Sabtu",
        Weekday::Sun => "Ahad",
    }
}

fn is_truthy(val: Option<&String>) -> bool {
    val.map(|s| matches!(s.trim().to_ascii_lowercase().as_str(), "1" | "true"))
        .unwrap_or(false)
}

fn is_enabled_default_true(val: Option<&String>) -> bool {
    match val {
        None => true,
        Some(v) => v.trim() == "1",
    }
}

fn extract_time_secs(row: &sqlx::mysql::MySqlRow, col: &str) -> i64 {
    if let Ok(t) = row.try_get::<NaiveTime, _>(col) {
        return i64::from(t.hour()) * 3600 + i64::from(t.minute()) * 60 + i64::from(t.second());
    }
    if let Ok(s) = row.try_get::<String, _>(col) {
        return parse_hms_to_secs(&s);
    }
    0
}

fn parse_hms_to_secs(s: &str) -> i64 {
    let mut parts = s.trim().split(':');
    let h: i64 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    let m: i64 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    let sec: i64 = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    h * 3600 + m * 60 + sec
}

fn resolve_waktu_absensi_val(col_type: Option<&str>, today_str: &str, now_time: &str) -> String {
    let is_datetime = col_type.is_none_or(|t| {
        let lower = t.trim().to_ascii_lowercase();
        lower.contains("datetime") || lower.contains("timestamp")
    });
    if is_datetime {
        format!("{today_str} {now_time}")
    } else {
        now_time.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::resolve_waktu_absensi_val;

    #[test]
    fn resolve_waktu_absensi_handles_column_types() {
        assert_eq!(
            resolve_waktu_absensi_val(Some("timestamp"), "2026-12-09", "13:58:35"),
            "2026-12-09 13:58:35"
        );
        assert_eq!(
            resolve_waktu_absensi_val(Some("DATETIME"), "2026-12-09", "13:58:35"),
            "2026-12-09 13:58:35"
        );
        assert_eq!(
            resolve_waktu_absensi_val(Some("time"), "2026-12-09", "13:58:35"),
            "13:58:35"
        );
        assert_eq!(
            resolve_waktu_absensi_val(None, "2026-12-09", "13:58:35"),
            "2026-12-09 13:58:35"
        );
    }
}
