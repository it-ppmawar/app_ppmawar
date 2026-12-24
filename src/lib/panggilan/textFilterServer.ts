import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import {
  checkTextFilter,
  DEFAULT_FILTER_UCAPAN_CONFIG,
  FILTER_UCAPAN_SETTING_KEY,
  FilterUcapanConfig,
  sanitizeFilterUcapanConfig,
  TextFilterResult,
} from './textFilter';

const CACHE_TTL_MS = 15_000;
let cachedConfig: FilterUcapanConfig | null = null;
let cachedAt = 0;

export function invalidateFilterUcapanCache(): void {
  cachedConfig = null;
  cachedAt = 0;
}

export async function getFilterUcapanConfig(forceRefresh = false): Promise<FilterUcapanConfig> {
  if (!forceRefresh && cachedConfig && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedConfig;
  }
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = ? LIMIT 1',
      [FILTER_UCAPAN_SETTING_KEY]
    );
    const config =
      rows.length > 0 && rows[0].nilai
        ? sanitizeFilterUcapanConfig(rows[0].nilai)
        : DEFAULT_FILTER_UCAPAN_CONFIG;
    cachedConfig = config;
    cachedAt = Date.now();
    return config;
  } catch (err) {
    console.warn('[TextFilter] Gagal membaca pengaturan filter dari DB, memakai default:', err);
    return cachedConfig || DEFAULT_FILTER_UCAPAN_CONFIG;
  }
}

export async function checkServerTextFilter(
  texts: string | Array<string | null | undefined>
): Promise<TextFilterResult> {
  const config = await getFilterUcapanConfig();
  return checkTextFilter(texts, config);
}
