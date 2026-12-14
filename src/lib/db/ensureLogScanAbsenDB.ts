type SqlExecutor = {
  query: (sql: string, values?: any[]) => Promise<any>;
  execute?: (sql: string, values?: any[]) => Promise<any>;
};

export type ScanAbsenMethod = 'qr' | 'scanner' | 'face';
export type ScanAbsenSubjek = 'santri' | 'guru' | 'tidak_dikenal';
export type ScanAbsenStatus =
  | 'BERHASIL'
  | 'SUDAH_ABSEN'
  | 'IZIN_SAKIT'
  | 'TIDAK_ADA_JADWAL'
  | 'MODE_LIBUR'
  | 'TIDAK_DITEMUKAN'
  | 'ERROR';

export interface LogScanAbsenEntry {
  tanggal: string;
  waktuScan: string;
  tipeSubjek: ScanAbsenSubjek;
  muridId?: number | null;
  guruId?: number | null;
  kodeScan?: string | null;
  nama: string;
  nis?: string | null;
  kamar?: string | null;
  asrama?: string | null;
  foto?: string | null;
  metode: ScanAbsenMethod;
  targetKategori?: string | null;
  jadwalRingkasan?: string | null;
  status: ScanAbsenStatus;
  pesan?: string | null;
  operator?: string | null;
  operatorId?: number | null;
}

let isEnsured = false;
let inFlightEnsure: Promise<boolean> | null = null;

function clip(value: string | null | undefined, maxLen: number): string | null {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).trim();
  if (!cleaned) return null;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 3)}...` : cleaned;
}

async function runCreateTable(executor: SqlExecutor): Promise<boolean> {
  try {
    await executor.query(`
      CREATE TABLE IF NOT EXISTS log_scan_absen (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tanggal DATE NOT NULL,
        waktu_scan TIME NOT NULL,
        tipe_subjek ENUM('santri', 'guru', 'tidak_dikenal') NOT NULL DEFAULT 'santri',
        murid_id INT NULL,
        guru_id INT NULL,
        kode_scan VARCHAR(100) NULL,
        nama VARCHAR(255) NOT NULL,
        nis VARCHAR(50) NULL,
        kamar VARCHAR(100) NULL,
        asrama VARCHAR(100) NULL,
        foto VARCHAR(500) NULL,
        metode ENUM('qr', 'scanner', 'face') NOT NULL DEFAULT 'qr',
        target_kategori VARCHAR(30) NULL,
        jadwal_ringkasan VARCHAR(500) NULL,
        status ENUM('BERHASIL', 'SUDAH_ABSEN', 'IZIN_SAKIT', 'TIDAK_ADA_JADWAL', 'MODE_LIBUR', 'TIDAK_DITEMUKAN', 'ERROR') NOT NULL DEFAULT 'BERHASIL',
        pesan VARCHAR(500) NULL,
        operator VARCHAR(100) NULL,
        operator_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_log_scan_tanggal_id (tanggal, id),
        INDEX idx_log_scan_tanggal_metode (tanggal, metode),
        INDEX idx_log_scan_tanggal_status (tanggal, status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    isEnsured = true;
    return true;
  } catch (err: any) {
    console.warn('[ensureLogScanAbsenDB] Gagal memastikan tabel log_scan_absen:', err?.message || err);
    return false;
  }
}

export async function ensureLogScanAbsenDB(executor: SqlExecutor): Promise<boolean> {
  if (isEnsured) return true;
  if (!inFlightEnsure) {
    inFlightEnsure = runCreateTable(executor).finally(() => {
      inFlightEnsure = null;
    });
  }
  return inFlightEnsure;
}

/**
 * Mencatat log setiap scan absensi (QR kamera, Scanner USB/Bluetooth, Face AI) secara non-fatal.
 * Kegagalan menulis log tidak akan menggagalkan proses absensi utama.
 */
export async function recordScanAbsenLog(
  executor: SqlExecutor,
  entry: LogScanAbsenEntry
): Promise<void> {
  try {
    const ok = await ensureLogScanAbsenDB(executor);
    if (!ok) return;

    await executor.query(
      `INSERT INTO log_scan_absen (
        tanggal, waktu_scan, tipe_subjek, murid_id, guru_id, kode_scan,
        nama, nis, kamar, asrama, foto, metode, target_kategori,
        jadwal_ringkasan, status, pesan, operator, operator_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.tanggal,
        entry.waktuScan,
        entry.tipeSubjek,
        entry.muridId ?? null,
        entry.guruId ?? null,
        clip(entry.kodeScan, 100),
        clip(entry.nama, 255) || 'Tidak Dikenal',
        clip(entry.nis, 50),
        clip(entry.kamar, 100),
        clip(entry.asrama, 100),
        clip(entry.foto, 500),
        entry.metode,
        clip(entry.targetKategori, 30),
        clip(entry.jadwalRingkasan, 500),
        entry.status,
        clip(entry.pesan, 500),
        clip(entry.operator, 100),
        entry.operatorId ?? null,
      ]
    );
  } catch (err: any) {
    console.warn('[recordScanAbsenLog] Gagal menyimpan log scan:', err?.message || err);
  }
}
