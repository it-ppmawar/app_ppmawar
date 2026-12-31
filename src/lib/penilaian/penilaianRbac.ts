import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { resolveStaffWilayah } from '@/lib/auth/resolveAsrama';

export interface GuruScope {
  waliKelasIds: Set<number>;
  taughtKelasIds: Set<number>;
  taughtMapelSet: Set<string>;
}

/** Mengambil cakupan kelas perwalian serta kelas & mata pelajaran yang diajar oleh guru. */
export async function getGuruScope(guruId: number | string): Promise<GuruScope> {
  const [waliRows] = await pool.execute<RowDataPacket[]>(
    'SELECT kelas_id FROM kelas_madin WHERE guru_id = ?',
    [guruId]
  );
  const waliKelasIds = new Set<number>(waliRows.map(r => Number(r.kelas_id)));

  const [jadwalRows] = await pool.execute<RowDataPacket[]>(
    'SELECT kelas_madin_id, mata_pelajaran FROM jadwal_madin WHERE guru_id = ?',
    [guruId]
  );
  const taughtKelasIds = new Set<number>();
  const taughtMapelSet = new Set<string>();
  jadwalRows.forEach(r => {
    const kId = Number(r.kelas_madin_id);
    if (kId) taughtKelasIds.add(kId);
    const m = String(r.mata_pelajaran || '').trim().toLowerCase();
    if (kId && m) taughtMapelSet.add(`${kId}::${m}`);
  });

  return { waliKelasIds, taughtKelasIds, taughtMapelSet };
}

/** Mengecek apakah guru berhak mengubah/menghapus nilai suatu mapel di kelas tertentu. */
export async function canGuruModifyMapel(
  guruId: number | string,
  kelasId: number | null,
  mapel: string,
  scope: GuruScope
): Promise<boolean> {
  if (!kelasId) return false;
  if (scope.waliKelasIds.has(kelasId)) return true;
  if (!scope.taughtKelasIds.has(kelasId)) return false;

  const mapelLower = String(mapel || '').trim().toLowerCase();
  if (!mapelLower) return false;
  if (scope.taughtMapelSet.has(`${kelasId}::${mapelLower}`)) return true;

  // Untuk "Mapel Khusus": izinkan selama mapel tersebut tidak sedang diampu guru lain di kelas yang sama
  const [otherRows] = await pool.execute<RowDataPacket[]>(
    'SELECT guru_id FROM jadwal_madin WHERE kelas_madin_id = ? AND LOWER(TRIM(mata_pelajaran)) = ? LIMIT 1',
    [kelasId, mapelLower]
  );
  if (otherRows.length === 0) return true;
  return Number(otherRows[0].guru_id) === Number(guruId);
}

/** Mengecek apakah nama kelas madin termasuk wilayah staf ('putra' | 'putri' | null). */
export function isNamaKelasInWilayah(namaKelas: string | null | undefined, wilayah: 'putra' | 'putri' | null): boolean {
  if (!wilayah) return true;
  const lower = String(namaKelas || '').toLowerCase();
  if (wilayah === 'putra') return lower.includes('putra');
  if (wilayah === 'putri') return lower.includes('putri');
  return true;
}

/** Menentukan wilayah efektif staf dari payload token (termasuk quick token) atau tabel users. */
export async function getEffectiveStaffWilayah(params: {
  role: string;
  userId: number | string | null;
  username: string;
  payload: any;
  isQuickToken?: boolean;
}): Promise<'putra' | 'putri' | null> {
  const { role, userId, username, payload, isQuickToken } = params;
  if (role !== 'staff') return null;

  // Pada quick token staf, hormati batas wilayah yang disematkan saat token dibuat
  const tokenWilayah = String(payload?.wilayah || '').toLowerCase().trim();
  if (tokenWilayah === 'putra' || tokenWilayah === 'putri') {
    return tokenWilayah;
  }
  if (isQuickToken && tokenWilayah === 'semua') {
    return null;
  }

  return resolveStaffWilayah(
    Number(userId || 0),
    role,
    username || '',
    payload?.namaAsrama || payload?.asrama || null
  );
}

/** Mengecek apakah suatu kelas_madin_id masuk dalam wilayah staf. */
export async function isKelasInStaffWilayah(
  kelasId: number | null,
  wilayah: 'putra' | 'putri' | null
): Promise<boolean> {
  if (!wilayah) return true;
  if (!kelasId) return false;
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT nama_kelas FROM kelas_madin WHERE kelas_id = ? LIMIT 1',
    [kelasId]
  );
  if (rows.length === 0) return false;
  return isNamaKelasInWilayah(rows[0].nama_kelas, wilayah);
}

/** Mengecek apakah seorang murid berada di kelas dalam wilayah staf. */
export async function isMuridInStaffWilayah(
  muridId: number,
  wilayah: 'putra' | 'putri' | null
): Promise<boolean> {
  if (!wilayah) return true;
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT COALESCE(km1.nama_kelas, '') as k1, COALESCE(km2.nama_kelas, '') as k2
     FROM murid m
     LEFT JOIN kelas_madin km1 ON m.kelas_madin_id = km1.kelas_id
     LEFT JOIN kelas_madin km2 ON m.kelas_madin_2_id = km2.kelas_id
     WHERE m.murid_id = ? LIMIT 1`,
    [muridId]
  );
  if (rows.length === 0) return false;
  return isNamaKelasInWilayah(rows[0].k1, wilayah) || isNamaKelasInWilayah(rows[0].k2, wilayah);
}

/** Mengelompokkan gender dan jenjang kelas madin (mengikuti pola halaman Tabel Jadwal). */
export function classifyMadinKelas(namaKelas: string): {
  gender: 'PUTRA' | 'PUTRI' | 'UMUM';
  jenjang: 'ULA' | 'WUSTHO' | 'MAK' | 'LAINNYA';
} {
  const n = String(namaKelas || '').toUpperCase();
  let gender: 'PUTRA' | 'PUTRI' | 'UMUM' = 'UMUM';
  if (n.includes('PUTRA')) gender = 'PUTRA';
  else if (n.includes('PUTRI')) gender = 'PUTRI';

  let jenjang: 'ULA' | 'WUSTHO' | 'MAK' | 'LAINNYA' = 'LAINNYA';
  if (n.includes('MAK')) jenjang = 'MAK';
  else if (n.includes('WUSTHO') || n.includes('WUSTA')) jenjang = 'WUSTHO';
  else if (n.includes('ULA')) jenjang = 'ULA';

  return { gender, jenjang };
}

/** Membuat kode huruf guru (A, B, ..., Z, AA, AB, ...) secara alfabetis seperti Tabel Jadwal. */
export function getTeacherAlphaCode(index1Based: number): string {
  let code = '';
  let temp = index1Based;
  while (temp > 0) {
    const remainder = (temp - 1) % 26;
    code = String.fromCharCode(65 + remainder) + code;
    temp = Math.floor((temp - remainder - 1) / 26);
  }
  return code || '?';
}

export function normalizeMapelKey(mapel: string): string {
  return String(mapel || '').trim().toLowerCase();
}
