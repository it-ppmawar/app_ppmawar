import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';

/**
 * Mengecek apakah pengaturan global "Mode Libur Pesantren" (`mode_libur`) sedang aktif.
 */
export async function isModeLiburActive(): Promise<boolean> {
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      "SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = 'mode_libur' LIMIT 1"
    );
    const val = rows[0]?.nilai;
    return val === '1' || val === 'true' || val === 1;
  } catch {
    return false;
  }
}
