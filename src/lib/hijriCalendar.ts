import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { ensureHijriDB } from '@/lib/ensureHijriDB';
import {
  addDaysToIsoDate,
  calculateMaghribTime,
  getWibDateTime,
  hijriToSolarDate,
  isJadwalHijriyahMatch,
  NAMA_BULAN_HIJRIYAH_ARAB,
  NAMA_BULAN_HIJRIYAH_LATIN,
  resolveHijriDate,
  solarDateToHijri,
  type HijriAnchor,
  type MaghribResult,
  type ResolvedHijriDate,
} from '@/lib/hijriCore';

export type { HijriAnchor, MaghribResult, ResolvedHijriDate };
export {
  addDaysToIsoDate,
  calculateMaghribTime,
  getWibDateTime,
  hijriToSolarDate,
  isJadwalHijriyahMatch,
  NAMA_BULAN_HIJRIYAH_ARAB,
  NAMA_BULAN_HIJRIYAH_LATIN,
  resolveHijriDate,
  solarDateToHijri,
};

export interface HijriSystemConfig {
  lat: string;
  lng: string;
  autoMaghrib: boolean;
  ihtiyathMinutes: number;
  fallbackMaghrib: string;
  offsetHari: number;
  anchors: HijriAnchor[];
}

export const HIJRI_SETTING_KEYS = [
  'lat_pesantren',
  'lng_pesantren',
  'hijri_auto_maghrib',
  'hijri_ihtiyath_maghrib_menit',
  'hijri_maghrib_fallback',
  'hijri_offset_hari',
] as const;

export const HIJRI_KATEGORI_OPTIONS = [
  { value: 'ramadhan', label: 'Ramadhan' },
  { value: 'muharram', label: 'Muharram' },
  { value: 'maulid', label: "Maulid (Rabi'ul Awwal)" },
  { value: 'rajab', label: 'Rajab' },
  { value: 'syaban', label: "Sya'ban" },
  { value: 'dzulhijjah', label: 'Dzulhijjah' },
  { value: 'hari_besar', label: 'Hari Besar Islam' },
  { value: 'lainnya', label: 'Lainnya' },
] as const;

/**
 * Mengambil konfigurasi koordinat, pengaturan Maghrib/offset, dan daftar anchor awal bulan
 * langsung dari database.
 */
export async function loadHijriSystemConfig(): Promise<HijriSystemConfig> {
  await ensureHijriDB();

  let settingsMap: Record<string, string> = {};
  try {
    const placeholders = HIJRI_SETTING_KEYS.map(() => '?').join(',');
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan IN (${placeholders})`,
      [...HIJRI_SETTING_KEYS]
    );
    for (const r of rows) {
      settingsMap[r.nama_pengaturan] = r.nilai ?? '';
    }
  } catch (err) {
    console.warn('[hijriCalendar] Gagal membaca pengaturan Hijriyah:', err);
  }

  let anchors: HijriAnchor[] = [];
  try {
    const [aRows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, tahun_hijriyah, bulan_hijriyah,
              DATE_FORMAT(tanggal_masehi_mulai, '%Y-%m-%d') AS tanggal_masehi_mulai,
              sumber, catatan
       FROM kalender_hijriyah_awal_bulan
       ORDER BY tahun_hijriyah DESC, bulan_hijriyah DESC`
    );
    anchors = aRows.map((r) => ({
      id: Number(r.id),
      tahun_hijriyah: Number(r.tahun_hijriyah),
      bulan_hijriyah: Number(r.bulan_hijriyah),
      tanggal_masehi_mulai: String(r.tanggal_masehi_mulai),
      sumber: r.sumber || 'manual',
      catatan: r.catatan || null,
    }));
  } catch (err) {
    console.warn('[hijriCalendar] Gagal membaca anchor awal bulan Hijriyah:', err);
  }

  const ihtiyathParsed = parseInt(settingsMap['hijri_ihtiyath_maghrib_menit'] || '2', 10);
  const offsetParsed = parseInt(settingsMap['hijri_offset_hari'] || '0', 10);
  const fallbackRaw = (settingsMap['hijri_maghrib_fallback'] || '18:00').trim();

  return {
    lat: (settingsMap['lat_pesantren'] || '').trim(),
    lng: (settingsMap['lng_pesantren'] || '').trim(),
    autoMaghrib: settingsMap['hijri_auto_maghrib'] !== '0',
    ihtiyathMinutes: Number.isFinite(ihtiyathParsed) ? Math.max(-15, Math.min(15, ihtiyathParsed)) : 2,
    fallbackMaghrib: /^\d{2}:\d{2}$/.test(fallbackRaw) ? fallbackRaw : '18:00',
    offsetHari: Number.isFinite(offsetParsed) ? Math.max(-3, Math.min(3, offsetParsed)) : 0,
    anchors,
  };
}

/**
 * Helper server-side praktis untuk mendapatkan tanggal Hijriyah saat ini (atau tanggal+jam tertentu)
 * mengikuti konfigurasi & koordinat pesantren.
 */
export async function getResolvedHijriNow(options?: {
  dateStr?: string;
  timeStr?: string;
  config?: HijriSystemConfig;
}): Promise<{ hijri: ResolvedHijriDate; config: HijriSystemConfig }> {
  const config = options?.config || (await loadHijriSystemConfig());
  const hijri = resolveHijriDate({
    dateStr: options?.dateStr,
    timeStr: options?.timeStr,
    lat: config.lat,
    lng: config.lng,
    autoMaghrib: config.autoMaghrib,
    ihtiyathMinutes: config.ihtiyathMinutes,
    fallbackMaghrib: config.fallbackMaghrib,
    offsetHari: config.offsetHari,
    anchors: config.anchors,
  });
  return { hijri, config };
}

/**
 * Membuat preview daftar hari dalam 1 bulan Hijriyah (29/30 hari) beserta tanggal Masehi
 * siang & malam sebelumnya (mulai Maghrib) + jam Maghrib masing-masing.
 */
export function buildHijriMonthPreview(
  tahunH: number,
  bulanH: number,
  config: HijriSystemConfig
): Array<{
  tanggalH: number;
  tanggalMasehiSiang: string;
  tanggalMasehiMalamMulai: string;
  maghribMalamMulai: string;
  maghribSiang: string;
  hariIndoSiang: string;
  hariLabelMalam: string;
  sumberKalender: 'anchor' | 'umalqura';
}> {
  const results: Array<{
    tanggalH: number;
    tanggalMasehiSiang: string;
    tanggalMasehiMalamMulai: string;
    maghribMalamMulai: string;
    maghribSiang: string;
    hariIndoSiang: string;
    hariLabelMalam: string;
    sumberKalender: 'anchor' | 'umalqura';
  }> = [];

  for (let t = 1; t <= 30; t++) {
    const solarSiang = hijriToSolarDate(tahunH, bulanH, t, config.anchors, config.offsetHari);
    if (!solarSiang) continue;

    // Pastikan tanggal ini benar-benar masih masuk bulan yang diminta (untuk bulan 29 hari)
    const verify = solarDateToHijri(solarSiang, config.anchors, config.offsetHari);
    if (verify.tahunH !== tahunH || verify.bulanH !== bulanH || verify.tanggalH !== t) {
      continue;
    }

    const solarMalamMulai = addDaysToIsoDate(solarSiang, -1);
    const maghribMalam = calculateMaghribTime({
      dateStr: solarMalamMulai,
      lat: config.lat,
      lng: config.lng,
      autoMaghrib: config.autoMaghrib,
      ihtiyathMinutes: config.ihtiyathMinutes,
      fallbackTime: config.fallbackMaghrib,
    });
    const maghribSiang = calculateMaghribTime({
      dateStr: solarSiang,
      lat: config.lat,
      lng: config.lng,
      autoMaghrib: config.autoMaghrib,
      ihtiyathMinutes: config.ihtiyathMinutes,
      fallbackTime: config.fallbackMaghrib,
    });

    const malamResolved = resolveHijriDate({
      dateStr: solarMalamMulai,
      timeStr: maghribMalam.timeStr,
      lat: config.lat,
      lng: config.lng,
      autoMaghrib: config.autoMaghrib,
      ihtiyathMinutes: config.ihtiyathMinutes,
      fallbackMaghrib: config.fallbackMaghrib,
      offsetHari: config.offsetHari,
      anchors: config.anchors,
    });

    const siangResolved = resolveHijriDate({
      dateStr: solarSiang,
      timeStr: '10:00',
      lat: config.lat,
      lng: config.lng,
      autoMaghrib: config.autoMaghrib,
      ihtiyathMinutes: config.ihtiyathMinutes,
      fallbackMaghrib: config.fallbackMaghrib,
      offsetHari: config.offsetHari,
      anchors: config.anchors,
    });

    results.push({
      tanggalH: t,
      tanggalMasehiSiang: solarSiang,
      tanggalMasehiMalamMulai: solarMalamMulai,
      maghribMalamMulai: maghribMalam.timeStr,
      maghribSiang: maghribSiang.timeStr,
      hariIndoSiang: siangResolved.hariIndo,
      hariLabelMalam: malamResolved.hariLabelPesantren,
      sumberKalender: verify.sumberKalender,
    });
  }

  return results;
}
