import pool from '@/lib/db';

let isEnsured = false;
let pendingPromise: Promise<void> | null = null;

/**
 * Inisialisasi tabel kalender & jadwal Hijriyah secara idempotent:
 * 1. kalender_hijriyah_awal_bulan (anchor resmi isbat/rukyat per bulan)
 * 2. jadwal_hijriyah (jadwal kegiatan Hijriyah setahun penuh)
 * 3. absensi_hijriyah (presensi santri dengan metadata Hijriyah + tanggal Masehi)
 * 4. jadwal_periode_khusus (mis. Mode Ramadhan: madin libur, quran override jam)
 * 5. jadwal_reguler_override (pergeseran jam / libur satuan per jadwal reguler)
 * 6. Kolom opsional absensi_guru.jadwal_hijriyah_id
 */
export async function ensureHijriDB(): Promise<void> {
  if (isEnsured) return;
  if (pendingPromise) return pendingPromise;

  pendingPromise = (async () => {
    try {
      // 1. Anchor awal bulan Hijriyah resmi (Kemenag/PBNU/Pesantren)
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS kalender_hijriyah_awal_bulan (
          id INT AUTO_INCREMENT PRIMARY KEY,
          tahun_hijriyah SMALLINT NOT NULL,
          bulan_hijriyah TINYINT NOT NULL,
          tanggal_masehi_mulai DATE NOT NULL,
          sumber ENUM('isbat_kemenag', 'rukyat_pbnu', 'hisab_pesantren', 'manual') NOT NULL DEFAULT 'manual',
          catatan VARCHAR(255) NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_tahun_bulan (tahun_hijriyah, bulan_hijriyah),
          INDEX idx_tgl_mulai (tanggal_masehi_mulai)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);

      // 2. Jadwal Hijriyah setahun penuh
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS jadwal_hijriyah (
          id INT AUTO_INCREMENT PRIMARY KEY,
          nama_kegiatan VARCHAR(150) NOT NULL,
          kategori VARCHAR(50) NOT NULL DEFAULT 'ramadhan',
          bulan_hijriyah TINYINT NOT NULL DEFAULT 9,
          pola_tanggal ENUM('semua', 'spesifik', 'rentang', 'ganjil', 'genap') NOT NULL DEFAULT 'semua',
          daftar_tanggal VARCHAR(100) NULL,
          tgl_mulai TINYINT NULL,
          tgl_selesai TINYINT NULL,
          filter_hari VARCHAR(100) NULL,
          waktu_bagian ENUM('malam', 'dini_hari', 'siang', 'bebas') NOT NULL DEFAULT 'bebas',
          jam_mulai TIME NOT NULL,
          jam_selesai TIME NOT NULL,
          lintas_maghrib TINYINT(1) NOT NULL DEFAULT 0,
          target_tipe ENUM('semua_santri', 'asrama', 'kamar', 'kelas_madin', 'kelas_quran', 'guru_only') NOT NULL DEFAULT 'semua_santri',
          target_id VARCHAR(100) NULL,
          guru_id INT NULL,
          tempat VARCHAR(150) NULL,
          wajib_absen_santri TINYINT(1) NOT NULL DEFAULT 1,
          wajib_absen_guru TINYINT(1) NOT NULL DEFAULT 1,
          kirim_pengingat TINYINT(1) NOT NULL DEFAULT 1,
          auto_alpha TINYINT(1) NOT NULL DEFAULT 0,
          aktif TINYINT(1) NOT NULL DEFAULT 1,
          keterangan TEXT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_hijri_bulan_aktif (bulan_hijriyah, aktif),
          INDEX idx_hijri_guru (guru_id),
          INDEX idx_hijri_kategori (kategori)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);

      // 3. Absensi Santri Hijriyah (tanggal DB tetap Masehi; metadata Hijriyah ikut disimpan)
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS absensi_hijriyah (
          absensi_hijriyah_id INT AUTO_INCREMENT PRIMARY KEY,
          jadwal_hijriyah_id INT NOT NULL,
          murid_id INT NOT NULL,
          tanggal DATE NOT NULL,
          tahun_hijriyah SMALLINT NOT NULL,
          bulan_hijriyah TINYINT NOT NULL,
          tanggal_hijriyah TINYINT NOT NULL,
          status ENUM('Hadir', 'Izin', 'Sakit', 'Alpha') NOT NULL DEFAULT 'Hadir',
          keterangan VARCHAR(255) NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_absensi_hijriyah_jadwal_murid_tgl (jadwal_hijriyah_id, murid_id, tanggal),
          INDEX idx_abs_hijri_tgl (tanggal),
          INDEX idx_abs_hijri_bln (tahun_hijriyah, bulan_hijriyah),
          INDEX idx_abs_hijri_murid (murid_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);

      // 4. Periode Khusus (contoh: Ramadhan 1448 H)
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS jadwal_periode_khusus (
          id INT AUTO_INCREMENT PRIMARY KEY,
          nama_periode VARCHAR(100) NOT NULL,
          aktif TINYINT(1) NOT NULL DEFAULT 0,
          mode_batas ENUM('hijriyah', 'masehi', 'manual') NOT NULL DEFAULT 'hijriyah',
          tahun_hijriyah SMALLINT NULL,
          bulan_hijriyah TINYINT NULL,
          tgl_h_mulai TINYINT NULL,
          tgl_h_selesai TINYINT NULL,
          tgl_m_mulai DATE NULL,
          tgl_m_selesai DATE NULL,
          madin_mode ENUM('normal', 'libur', 'override') NOT NULL DEFAULT 'libur',
          quran_mode ENUM('normal', 'libur', 'override') NOT NULL DEFAULT 'override',
          kegiatan_mode ENUM('normal', 'libur', 'override') NOT NULL DEFAULT 'normal',
          hijriyah_aktif TINYINT(1) NOT NULL DEFAULT 1,
          catatan TEXT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_periode_aktif (aktif)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);

      // 5. Override Jam / Libur per jadwal reguler selama periode khusus
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS jadwal_reguler_override (
          id INT AUTO_INCREMENT PRIMARY KEY,
          periode_id INT NOT NULL,
          tipe ENUM('madin', 'quran', 'kegiatan') NOT NULL,
          jadwal_id INT NOT NULL,
          is_libur TINYINT(1) NOT NULL DEFAULT 0,
          jam_mulai_override TIME NULL,
          jam_selesai_override TIME NULL,
          hari_override VARCHAR(20) NULL,
          keterangan VARCHAR(255) NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_periode_tipe_jadwal (periode_id, tipe, jadwal_id),
          INDEX idx_override_periode (periode_id, tipe)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);

      // 6. Kolom opsional pada absensi_guru untuk mencatat absensi jadwal Hijriyah
      try {
        await pool.execute(`
          ALTER TABLE absensi_guru
          ADD COLUMN jadwal_hijriyah_id INT NULL
        `);
      } catch {
        // Kolom sudah ada
      }

      // 7. Pastikan default pengaturan Hijriyah tersedia di pengaturan_absensi_otomatis
      const defaults: Array<[string, string]> = [
        ['hijri_auto_maghrib', '1'],
        ['hijri_ihtiyath_maghrib_menit', '2'],
        ['hijri_maghrib_fallback', '18:00'],
        ['hijri_offset_hari', '0'],
      ];
      for (const [key, val] of defaults) {
        try {
          await pool.execute(
            `INSERT IGNORE INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?)`,
            [key, val]
          );
        } catch {
          // Abaikan jika tabel belum siap
        }
      }

      isEnsured = true;
    } catch (err) {
      console.error('[ensureHijriDB] Gagal memastikan skema DB Hijriyah:', err);
      throw err;
    } finally {
      pendingPromise = null;
    }
  })();

  return pendingPromise;
}
