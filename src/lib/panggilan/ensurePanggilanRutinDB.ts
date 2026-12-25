import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import {
  BELL_AUTO_SYNC_SETTING_KEY,
  BELL_SCHEDULE_VERSION_KEY,
  BellAutoSyncConfig,
  BellRoutineRecord,
  sanitizeBahasa,
  sanitizeBellAutoSyncConfig,
  sanitizeHariList,
  sanitizeJenisSuara,
  sanitizeModeSuara,
  sanitizeNadaBel,
  sanitizeStringList,
  sanitizeTargetRoles,
  clampPengulangan,
  clampRate,
  clampVolume,
  parseTtsSegments,
} from './bellChimes';

let ensured = false;
let ensuringPromise: Promise<void> | null = null;

async function safeAlter(sql: string) {
  try {
    await pool.execute(sql);
  } catch {
    // Kolom/index sudah ada atau tidak perlu diubah
  }
}

export async function ensurePanggilanRutinDB(): Promise<void> {
  if (ensured) return;
  if (ensuringPromise) return ensuringPromise;

  ensuringPromise = (async () => {
    try {
      // 1. Pastikan kolom tambahan di panggilan_santri untuk bell & nada khusus tersedia
      await safeAlter(`ALTER TABLE panggilan_santri ADD COLUMN tipe_panggilan VARCHAR(30) DEFAULT 'santri' AFTER jenis_suara`);
      await safeAlter(`ALTER TABLE panggilan_santri ADD COLUMN nada_bel VARCHAR(40) DEFAULT 'chime_default' AFTER tipe_panggilan`);
      await safeAlter(`ALTER TABLE panggilan_santri ADD COLUMN mode_suara VARCHAR(20) DEFAULT 'bell_and_tts' AFTER nada_bel`);
      await safeAlter(`ALTER TABLE panggilan_santri ADD COLUMN volume DECIMAL(3,2) DEFAULT 1.00 AFTER mode_suara`);
      await safeAlter(`ALTER TABLE panggilan_santri ADD COLUMN rate DECIMAL(3,2) DEFAULT 0.88 AFTER volume`);
      await safeAlter(`ALTER TABLE panggilan_santri ADD COLUMN rutin_key VARCHAR(160) NULL AFTER rate`);
      await safeAlter(`ALTER TABLE panggilan_santri ADD COLUMN segmen_tts TEXT NULL AFTER bahasa`);
      await safeAlter(`ALTER TABLE panggilan_santri ADD INDEX idx_rutin_key (rutin_key)`);

      // 2. Tabel panggilan_rutin (jadwal bell kustom & hasil impor)
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS panggilan_rutin (
          id INT AUTO_INCREMENT PRIMARY KEY,
          label VARCHAR(150) NOT NULL,
          jam CHAR(5) NOT NULL,
          hari TEXT NULL,
          aktif TINYINT(1) DEFAULT 1,
          sumber VARCHAR(20) DEFAULT 'custom',
          ikuti_mode_libur TINYINT(1) DEFAULT 1,
          mode_suara VARCHAR(20) DEFAULT 'bell_and_tts',
          nada_bel VARCHAR(40) DEFAULT 'chime_default',
          teks_panggilan TEXT NULL,
          bahasa VARCHAR(5) DEFAULT 'id',
          segmen_tts TEXT NULL,
          jenis_suara ENUM('pria','wanita','auto') DEFAULT 'pria',
          pengulangan TINYINT DEFAULT 1,
          volume DECIMAL(3,2) DEFAULT 1.00,
          rate DECIMAL(3,2) DEFAULT 0.88,
          target_asrama TEXT NULL,
          kirim_toa TINYINT(1) DEFAULT 1,
          kirim_push TINYINT(1) DEFAULT 1,
          target_roles TEXT NULL,
          urutan INT DEFAULT 0,
          created_by INT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_aktif_jam (aktif, jam)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);

      // 3. Tabel panggilan_rutin_log (anti-duplikat & feed banner notifikasi in-app)
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS panggilan_rutin_log (
          id INT AUTO_INCREMENT PRIMARY KEY,
          rutin_key VARCHAR(160) NOT NULL,
          tanggal DATE NOT NULL,
          jam CHAR(5) NOT NULL,
          label VARCHAR(150) NOT NULL,
          sumber VARCHAR(20) NOT NULL DEFAULT 'custom',
          nada_bel VARCHAR(40) DEFAULT 'chime_default',
          mode_suara VARCHAR(20) DEFAULT 'bell_and_tts',
          teks_panggilan TEXT NULL,
          target_asrama_list TEXT NULL,
          target_roles TEXT NULL,
          toa_inserted INT DEFAULT 0,
          push_sent INT DEFAULT 0,
          push_targeted INT DEFAULT 0,
          executed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_rutin_exec (rutin_key, tanggal, jam),
          INDEX idx_executed_at (executed_at),
          INDEX idx_tanggal (tanggal)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);

      await safeAlter(`ALTER TABLE panggilan_rutin ADD COLUMN segmen_tts TEXT NULL AFTER bahasa`);

      ensured = true;
    } finally {
      ensuringPromise = null;
    }
  })();

  return ensuringPromise;
}

export function mapRowToBellRoutine(row: any): BellRoutineRecord {
  return {
    id: Number(row.id),
    label: String(row.label || '').trim(),
    jam: String(row.jam || '07:00').slice(0, 5),
    hari: sanitizeHariList(row.hari),
    aktif: Boolean(row.aktif),
    sumber: row.sumber === 'impor' ? 'impor' : 'custom',
    ikuti_mode_libur: row.ikuti_mode_libur === undefined || row.ikuti_mode_libur === null ? true : Boolean(row.ikuti_mode_libur),
    mode_suara: sanitizeModeSuara(row.mode_suara),
    nada_bel: sanitizeNadaBel(row.nada_bel),
    teks_panggilan: String(row.teks_panggilan || ''),
    bahasa: sanitizeBahasa(row.bahasa),
    segmen_tts: parseTtsSegments(row.segmen_tts),
    jenis_suara: sanitizeJenisSuara(row.jenis_suara),
    pengulangan: clampPengulangan(row.pengulangan, 1),
    volume: clampVolume(row.volume, 1.0),
    rate: clampRate(row.rate, 0.88),
    target_asrama: sanitizeStringList(row.target_asrama),
    kirim_toa: row.kirim_toa === undefined || row.kirim_toa === null ? true : Boolean(row.kirim_toa),
    kirim_push: row.kirim_push === undefined || row.kirim_push === null ? true : Boolean(row.kirim_push),
    target_roles: sanitizeTargetRoles(row.target_roles),
    urutan: Number(row.urutan || 0),
  };
}

export async function getBellAutoSyncConfig(): Promise<BellAutoSyncConfig> {
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = ? LIMIT 1',
      [BELL_AUTO_SYNC_SETTING_KEY]
    );
    if (rows.length > 0 && rows[0].nilai) {
      return sanitizeBellAutoSyncConfig(rows[0].nilai);
    }
  } catch {
    // Non-fatal
  }
  return sanitizeBellAutoSyncConfig(null);
}

export async function saveBellAutoSyncConfig(config: BellAutoSyncConfig): Promise<void> {
  const json = JSON.stringify(config);
  await pool.execute(
    `INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE nilai = VALUES(nilai)`,
    [BELL_AUTO_SYNC_SETTING_KEY, json]
  );
  await bumpBellScheduleVersion();
}

export async function bumpBellScheduleVersion(): Promise<string> {
  const next = String(Date.now());
  try {
    await pool.execute(
      `INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE nilai = VALUES(nilai)`,
      [BELL_SCHEDULE_VERSION_KEY, next]
    );
  } catch {
    // Non-fatal
  }
  return next;
}

export async function getBellScheduleVersion(): Promise<string> {
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = ? LIMIT 1',
      [BELL_SCHEDULE_VERSION_KEY]
    );
    if (rows.length > 0 && rows[0].nilai) return String(rows[0].nilai);
  } catch {
    // Non-fatal
  }
  return '1';
}

export async function isModeLiburActive(): Promise<boolean> {
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = "mode_libur" LIMIT 1'
    );
    if (rows.length > 0) {
      const val = String(rows[0].nilai || '').toLowerCase();
      return val === '1' || val === 'true';
    }
  } catch {
    // Non-fatal
  }
  return false;
}
