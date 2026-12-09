type SqlExecutor = {
  execute?: (sql: string, values?: any[]) => Promise<any>;
  query?: (sql: string, values?: any[]) => Promise<any>;
};

let cachedIsDateTime: boolean | null = null;
let cachedHasUniqueDay: boolean | null = null;

/**
 * Deteksi apakah tabel `absensi_guru` memiliki unique index `unique_guru_tanggal`
 * pada `(guru_id, tanggal)`, dan cache hasilnya di level proses.
 */
export async function hasAbsensiGuruUniqueDayIndex(executor: SqlExecutor): Promise<boolean> {
  if (cachedHasUniqueDay !== null) {
    return cachedHasUniqueDay;
  }

  try {
    const sql = `SELECT COUNT(*) AS cnt
      FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'absensi_guru'
        AND INDEX_NAME = 'unique_guru_tanggal'
        AND NON_UNIQUE = 0`;
    const res = executor.execute
      ? await executor.execute(sql)
      : executor.query
      ? await executor.query(sql)
      : null;

    const rows = Array.isArray(res) ? res[0] : null;
    if (Array.isArray(rows) && rows.length > 0) {
      cachedHasUniqueDay = Number(rows[0].cnt || 0) > 0;
      return cachedHasUniqueDay;
    }

    cachedHasUniqueDay = false;
    return false;
  } catch {
    return false;
  }
}

/**
 * Deteksi apakah kolom `absensi_guru.waktu_absensi` bertipe DATETIME/TIMESTAMP
 * (bukan TIME), dan cache hasilnya di level proses.
 */
export async function isAbsensiGuruWaktuDateTime(executor: SqlExecutor): Promise<boolean> {
  if (cachedIsDateTime !== null) {
    return cachedIsDateTime;
  }

  try {
    const sql = "SHOW COLUMNS FROM absensi_guru LIKE 'waktu_absensi'";
    const res = executor.execute
      ? await executor.execute(sql)
      : executor.query
      ? await executor.query(sql)
      : null;

    const rows = Array.isArray(res) ? res[0] : null;
    if (Array.isArray(rows) && rows.length > 0) {
      const colType = String(rows[0].Type || '').toLowerCase();
      cachedIsDateTime = colType.includes('datetime') || colType.includes('timestamp');
      return cachedIsDateTime;
    }

    cachedIsDateTime = false;
    return false;
  } catch {
    return false;
  }
}

/**
 * Format nilai `waktu_absensi` agar sesuai tipe kolom di MySQL (`YYYY-MM-DD HH:mm:ss`
 * untuk DATETIME/TIMESTAMP atau `HH:mm:ss` untuk TIME).
 */
export async function formatWaktuAbsensiGuru(
  executor: SqlExecutor,
  tanggal: string,
  timeStr: string
): Promise<string> {
  let cleanTime = (timeStr || '').trim();
  if (/^\d{2}:\d{2}$/.test(cleanTime)) {
    cleanTime = `${cleanTime}:00`;
  } else if (!/^\d{2}:\d{2}:\d{2}$/.test(cleanTime)) {
    cleanTime = new Date().toLocaleTimeString('sv-SE', {
      timeZone: 'Asia/Jakarta',
      hour12: false,
    });
  }

  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test((tanggal || '').trim())
    ? tanggal.trim()
    : new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());

  const isDt = await isAbsensiGuruWaktuDateTime(executor);
  return isDt ? `${cleanDate} ${cleanTime}` : cleanTime;
}

/**
 * Ekstrak jam tampilan `HH:mm` secara aman dari nilai `TIME`, `DATETIME`, atau `Date`.
 * Membersihkan data korup lama (mis. `2006-01-15 00:00:00` akibat insert TIME ke DATETIME).
 */
export function extractDisplayTimeHHMM(val: unknown): string {
  if (!val) return '';

  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(val);

    let year = '';
    let hour = '';
    let minute = '';
    for (const p of parts) {
      if (p.type === 'year') year = p.value;
      else if (p.type === 'hour') hour = p.value === '24' ? '00' : p.value;
      else if (p.type === 'minute') minute = p.value;
    }

    if (!hour || !minute) return '';
    if (Number(year) < 2024 && hour === '00' && minute === '00') {
      return '';
    }
    return `${hour}:${minute}`;
  }

  const s = String(val).trim();
  if (!s) return '';

  const isoMatch = s.match(/^(\d{4})-\d{2}-\d{2}[ T](\d{2}:\d{2})(?::\d{2})?/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const hhmm = isoMatch[2];
    if (year < 2024 && hhmm === '00:00') {
      return '';
    }
    return hhmm;
  }

  const timeMatch = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (timeMatch) {
    return `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
  }

  const yearMatch = s.match(/\b(\d{4})\b/);
  const strTimeMatch = s.match(/\b(\d{2}:\d{2}):\d{2}\b/);
  if (yearMatch && strTimeMatch) {
    const year = Number(yearMatch[1]);
    const hhmm = strTimeMatch[1];
    if (year < 2024 && hhmm === '00:00') {
      return '';
    }
    return hhmm;
  }

  return '';
}
