import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { isValidIsoDate, SEMESTER_SETTING_KEYS } from '@/lib/penilaian/semesterPeriode';
import {
  JAM_TERLARANG_SETTING_KEY,
  sanitizeJamTerlarangConfig,
  validateJamTerlarangConfig,
} from '@/lib/panggilan/jamTerlarang';
import {
  FILTER_UCAPAN_SETTING_KEY,
  sanitizeFilterUcapanConfig,
} from '@/lib/panggilan/textFilter';
import { invalidateFilterUcapanCache } from '@/lib/panggilan/textFilterServer';
import {
  sanitizeTtsEngineConfig,
  TTS_ENGINE_SETTING_KEY,
} from '@/lib/panggilan/ttsConfig';
import { invalidateTtsEngineCache } from '@/lib/panggilan/ttsEngine';

const PUBLIC_SETTING_KEYS = [
  'mode_libur',
  'jeda_panggilan_wali',
  'jeda_panggilan_pengurus',
  'lat_pesantren',
  'lng_pesantren',
  'radius_absen',
  'radius_panggilan_wali',
  'gps_scan_absen_wajib',
  'hijri_auto_maghrib',
  'hijri_ihtiyath_maghrib_menit',
  'hijri_maghrib_fallback',
  'hijri_offset_hari',
  JAM_TERLARANG_SETTING_KEY,
  FILTER_UCAPAN_SETTING_KEY,
  ...SEMESTER_SETTING_KEYS,
] as const;

async function upsertSetting(key: string, value: string) {
  await pool.execute(
    'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
    [key, value, value]
  );
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const publicOnly = searchParams.get('public') === '1';

    // Pengaturan publik non-sensitif (lokasi, jeda, jam terlarang, periode akademik) dapat diakses tanpa login
    // supaya halaman pintasan guru dan halaman santri/wali dapat membaca defaultnya.
    if (publicOnly) {
      const placeholders = PUBLIC_SETTING_KEYS.map(() => '?').join(',');
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan IN (${placeholders})`,
        [...PUBLIC_SETTING_KEYS]
      );
      const settings: Record<string, string> = {};
      rows.forEach((row: any) => { settings[row.nama_pengaturan] = row.nilai; });
      return NextResponse.json({ success: true, data: settings, server_time: new Date().toISOString() });
    }

    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const isAdmin = payload.role === 'admin';

    if (!isAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM pengaturan_absensi_otomatis');
    
    // Convert to key-value pairs
    const settings: Record<string, string> = {};
    rows.forEach(row => {
      settings[row.nama_pengaturan] = row.nilai;
    });

    return NextResponse.json({ success: true, data: settings, server_time: new Date().toISOString() });
  } catch (error: any) {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token);
    if (!payload || (payload as any).role !== 'admin') {
      return NextResponse.json({ error: 'Hanya Admin Utama yang dapat mengubah pengaturan sistem' }, { status: 403 });
    }

    const body = await request.json();
    const {
      semester_aktif,
      tahun_ajaran_aktif,
      periode_filter_mode,
      periode_sem1_mulai,
      periode_sem1_selesai,
      periode_sem2_mulai,
      periode_sem2_selesai,
      absensi_otomatis, 
      absensi_otomatis_madin,
      absensi_otomatis_quran,
      absensi_otomatis_kegiatan,
      absensi_otomatis_santri,
      absensi_otomatis_santri_madin,
      absensi_otomatis_santri_quran,
      absensi_otomatis_santri_kegiatan,
      waktu_tenggang, 
      waktu_mulai, 
      lat_pesantren, 
      lng_pesantren, 
      radius_absen, 
      gps_scan_absen_wajib,
      scan_absen_kamar_otomatis,
      hijri_auto_maghrib,
      hijri_ihtiyath_maghrib_menit,
      hijri_maghrib_fallback,
      hijri_offset_hari,
      rutinitas_sinkronisasi, 
      nomor_cs, 
      mode_libur,
      wa_scheduler_api_key,
      wa_scheduler_endpoint,
      wa_scheduler_lead_time,
      wa_scheduler_is_loop,
      jeda_panggilan_wali,
      jeda_panggilan_pengurus,
      radius_panggilan_wali,
      jam_terlarang_panggilan,
      filter_ucapan_tts,
      tts_engine_config,
      // Telegram Bot settings
      telegram_bot_token,
      telegram_notification_mode,
      telegram_kepala_madin_putra_chat_id,
      telegram_kepala_madin_putri_chat_id,
      telegram_kepala_madin_chat_id,
      telegram_auto_reminder_guru,
      telegram_auto_rekap_kepala_madin,
      telegram_auto_notif_wali,
    } = body;

    if (semester_aktif !== undefined) {
      const val = ['1', '2'].includes(String(semester_aktif)) ? String(semester_aktif) : '1';
      await upsertSetting('semester_aktif', val);
    }

    if (tahun_ajaran_aktif !== undefined) {
      await upsertSetting('tahun_ajaran_aktif', tahun_ajaran_aktif.toString().trim());
    }

    if (periode_filter_mode !== undefined) {
      const allowedModes = ['semua', 'otomatis', 'kustom'];
      const modeVal = allowedModes.includes(String(periode_filter_mode)) ? String(periode_filter_mode) : 'semua';
      await upsertSetting('periode_filter_mode', modeVal);
    }

    const customDateChecks = [
      {
        startKey: 'periode_sem1_mulai',
        startRaw: periode_sem1_mulai,
        endKey: 'periode_sem1_selesai',
        endRaw: periode_sem1_selesai,
        label: 'Semester 1 (Ganjil)',
      },
      {
        startKey: 'periode_sem2_mulai',
        startRaw: periode_sem2_mulai,
        endKey: 'periode_sem2_selesai',
        endRaw: periode_sem2_selesai,
        label: 'Semester 2 (Genap)',
      },
    ];
    for (const { startKey, startRaw, endKey, endRaw, label } of customDateChecks) {
      const startVal = startRaw !== undefined ? String(startRaw).trim() : undefined;
      const endVal = endRaw !== undefined ? String(endRaw).trim() : undefined;

      if (startVal && !isValidIsoDate(startVal)) {
        return NextResponse.json({ error: `Format tanggal mulai ${label} tidak valid` }, { status: 400 });
      }
      if (endVal && !isValidIsoDate(endVal)) {
        return NextResponse.json({ error: `Format tanggal selesai ${label} tidak valid` }, { status: 400 });
      }
      if (startVal && endVal && startVal > endVal) {
        return NextResponse.json(
          { error: `Tanggal mulai ${label} tidak boleh melebihi tanggal selesai` },
          { status: 400 }
        );
      }
      if (startVal !== undefined) await upsertSetting(startKey, startVal);
      if (endVal !== undefined) await upsertSetting(endKey, endVal);
    }

    if (jam_terlarang_panggilan !== undefined) {
      const sanitizedJam = sanitizeJamTerlarangConfig(jam_terlarang_panggilan);
      const validationErr = validateJamTerlarangConfig(sanitizedJam);
      if (validationErr) {
        return NextResponse.json({ error: validationErr }, { status: 400 });
      }
      await pool
        .query('ALTER TABLE pengaturan_absensi_otomatis MODIFY nilai TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci')
        .catch(() => {});
      await upsertSetting(JAM_TERLARANG_SETTING_KEY, JSON.stringify(sanitizedJam));
    }

    if (filter_ucapan_tts !== undefined) {
      const sanitizedFilter = sanitizeFilterUcapanConfig(filter_ucapan_tts);
      await pool
        .query('ALTER TABLE pengaturan_absensi_otomatis MODIFY nilai TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci')
        .catch(() => {});
      await upsertSetting(FILTER_UCAPAN_SETTING_KEY, JSON.stringify(sanitizedFilter));
      invalidateFilterUcapanCache();
    }

    if (tts_engine_config !== undefined) {
      const sanitizedTts = sanitizeTtsEngineConfig(tts_engine_config);
      await pool
        .query('ALTER TABLE pengaturan_absensi_otomatis MODIFY nilai TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci')
        .catch(() => {});
      await upsertSetting(TTS_ENGINE_SETTING_KEY, JSON.stringify(sanitizedTts));
      invalidateTtsEngineCache();
    }

    if (wa_scheduler_api_key !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['wa_scheduler_api_key', wa_scheduler_api_key.toString().trim(), wa_scheduler_api_key.toString().trim()]
      );
    }

    if (wa_scheduler_endpoint !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['wa_scheduler_endpoint', wa_scheduler_endpoint.toString().trim(), wa_scheduler_endpoint.toString().trim()]
      );
    }

    if (wa_scheduler_lead_time !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['wa_scheduler_lead_time', wa_scheduler_lead_time.toString().trim(), wa_scheduler_lead_time.toString().trim()]
      );
    }

    if (wa_scheduler_is_loop !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['wa_scheduler_is_loop', wa_scheduler_is_loop ? '1' : '0', wa_scheduler_is_loop ? '1' : '0']
      );
    }

    if (nomor_cs !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['nomor_cs', nomor_cs.toString(), nomor_cs.toString()]
      );
    }

    if (absensi_otomatis !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['absensi_otomatis_guru', absensi_otomatis ? '1' : '0', absensi_otomatis ? '1' : '0']
      );
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['absensi_otomatis', absensi_otomatis ? '1' : '0', absensi_otomatis ? '1' : '0']
      );
    }

    if (absensi_otomatis_madin !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['absensi_otomatis_madin', absensi_otomatis_madin ? '1' : '0', absensi_otomatis_madin ? '1' : '0']
      );
    }

    if (absensi_otomatis_quran !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['absensi_otomatis_quran', absensi_otomatis_quran ? '1' : '0', absensi_otomatis_quran ? '1' : '0']
      );
    }

    if (absensi_otomatis_kegiatan !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['absensi_otomatis_kegiatan', absensi_otomatis_kegiatan ? '1' : '0', absensi_otomatis_kegiatan ? '1' : '0']
      );
    }

    if (absensi_otomatis_santri !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['absensi_otomatis_santri', absensi_otomatis_santri ? '1' : '0', absensi_otomatis_santri ? '1' : '0']
      );
    }

    if (absensi_otomatis_santri_madin !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['absensi_otomatis_santri_madin', absensi_otomatis_santri_madin ? '1' : '0', absensi_otomatis_santri_madin ? '1' : '0']
      );
    }

    if (absensi_otomatis_santri_quran !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['absensi_otomatis_santri_quran', absensi_otomatis_santri_quran ? '1' : '0', absensi_otomatis_santri_quran ? '1' : '0']
      );
    }

    if (absensi_otomatis_santri_kegiatan !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['absensi_otomatis_santri_kegiatan', absensi_otomatis_santri_kegiatan ? '1' : '0', absensi_otomatis_santri_kegiatan ? '1' : '0']
      );
    }

    if (mode_libur !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['mode_libur', mode_libur ? '1' : '0', mode_libur ? '1' : '0']
      );
    }

    if (waktu_tenggang !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['waktu_tenggang_absensi', waktu_tenggang.toString(), waktu_tenggang.toString()]
      );
    }

    if (waktu_mulai !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['waktu_mulai_absensi', waktu_mulai.toString(), waktu_mulai.toString()]
      );
    }

    if (lat_pesantren !== undefined) {
      const cleanLat = lat_pesantren.toString().replace(',', '.').trim();
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['lat_pesantren', cleanLat, cleanLat]
      );
    }

    if (lng_pesantren !== undefined) {
      const cleanLng = lng_pesantren.toString().replace(',', '.').trim();
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['lng_pesantren', cleanLng, cleanLng]
      );
    }

    if (radius_absen !== undefined) {
      const cleanRadius = radius_absen.toString().replace(',', '.').trim();
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['radius_absen', cleanRadius, cleanRadius]
      );
    }

    if (gps_scan_absen_wajib !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['gps_scan_absen_wajib', gps_scan_absen_wajib ? '1' : '0', gps_scan_absen_wajib ? '1' : '0']
      );
    }

    if (scan_absen_kamar_otomatis !== undefined) {
      await upsertSetting('scan_absen_kamar_otomatis', scan_absen_kamar_otomatis ? '1' : '0');
    }

    if (hijri_auto_maghrib !== undefined) {
      await upsertSetting('hijri_auto_maghrib', hijri_auto_maghrib ? '1' : '0');
    }

    if (hijri_ihtiyath_maghrib_menit !== undefined) {
      const val = Math.max(-15, Math.min(15, parseInt(String(hijri_ihtiyath_maghrib_menit), 10) || 0)).toString();
      await upsertSetting('hijri_ihtiyath_maghrib_menit', val);
    }

    if (hijri_maghrib_fallback !== undefined) {
      const raw = String(hijri_maghrib_fallback).trim();
      const val = /^\d{2}:\d{2}$/.test(raw) ? raw : '18:00';
      await upsertSetting('hijri_maghrib_fallback', val);
    }

    if (hijri_offset_hari !== undefined) {
      const val = Math.max(-3, Math.min(3, parseInt(String(hijri_offset_hari), 10) || 0)).toString();
      await upsertSetting('hijri_offset_hari', val);
    }

    if (rutinitas_sinkronisasi !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?', 
        ['rutinitas_sinkronisasi', rutinitas_sinkronisasi.toString(), rutinitas_sinkronisasi.toString()]
      );
    }

    if (jeda_panggilan_wali !== undefined) {
      const val = Math.max(0, parseInt(jeda_panggilan_wali) || 0).toString();
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['jeda_panggilan_wali', val, val]
      );
    }

    if (jeda_panggilan_pengurus !== undefined) {
      const val = Math.max(0, parseInt(jeda_panggilan_pengurus) || 0).toString();
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['jeda_panggilan_pengurus', val, val]
      );
    }

    if (radius_panggilan_wali !== undefined) {
      const val = radius_panggilan_wali ? '1' : '0';
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['radius_panggilan_wali', val, val]
      );
    }

    // ── Telegram Bot Settings ───────────────────────────────────────────────
    if (telegram_bot_token !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['telegram_bot_token', telegram_bot_token.toString().trim(), telegram_bot_token.toString().trim()]
      );
    }

    if (telegram_notification_mode !== undefined) {
      const allowed = ['telegram_only', 'wa_only', 'both'];
      const val = allowed.includes(telegram_notification_mode) ? telegram_notification_mode : 'both';
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['telegram_notification_mode', val, val]
      );
    }

    if (telegram_kepala_madin_putra_chat_id !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['telegram_kepala_madin_putra_chat_id', telegram_kepala_madin_putra_chat_id.toString().trim(), telegram_kepala_madin_putra_chat_id.toString().trim()]
      );
    }

    if (telegram_kepala_madin_putri_chat_id !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['telegram_kepala_madin_putri_chat_id', telegram_kepala_madin_putri_chat_id.toString().trim(), telegram_kepala_madin_putri_chat_id.toString().trim()]
      );
    }

    if (telegram_kepala_madin_chat_id !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['telegram_kepala_madin_chat_id', telegram_kepala_madin_chat_id.toString().trim(), telegram_kepala_madin_chat_id.toString().trim()]
      );
    }

    if (telegram_auto_reminder_guru !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['telegram_auto_reminder_guru', telegram_auto_reminder_guru ? '1' : '0', telegram_auto_reminder_guru ? '1' : '0']
      );
    }

    if (telegram_auto_rekap_kepala_madin !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['telegram_auto_rekap_kepala_madin', telegram_auto_rekap_kepala_madin ? '1' : '0', telegram_auto_rekap_kepala_madin ? '1' : '0']
      );
    }

    if (telegram_auto_notif_wali !== undefined) {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        ['telegram_auto_notif_wali', telegram_auto_notif_wali ? '1' : '0', telegram_auto_notif_wali ? '1' : '0']
      );
    }

    return NextResponse.json({ success: true, message: 'Pengaturan berhasil disimpan' });
  } catch (error: any) {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

