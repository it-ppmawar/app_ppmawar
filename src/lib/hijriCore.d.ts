export interface HijriAnchor {
  id?: number;
  tahun_hijriyah: number;
  bulan_hijriyah: number;
  tanggal_masehi_mulai: string;
  sumber?: 'isbat_kemenag' | 'rukyat_pbnu' | 'hisab_pesantren' | 'manual';
  catatan?: string | null;
}

export interface MaghribResult {
  timeStr: string;
  minutes: number;
  source: 'astronomical' | 'fallback';
  rawTimeStr?: string;
  ihtiyathMinutes?: number;
  error: string | null;
}

export interface ResolvedHijriDate {
  tahunH: number;
  bulanH: number;
  tanggalH: number;
  namaBulanH: string;
  namaBulanArab: string;
  sumberKalender: 'anchor' | 'umalqura';
  anchorSumber: string | null;
  tanggalMasehi: string;
  tanggalMasehiLabel: string;
  jamWib: string;
  tanggalEfektifMasehi: string;
  maghribTime: string;
  maghribMinutes: number;
  maghribSource: 'astronomical' | 'fallback';
  maghribError: string | null;
  isSetelahMaghrib: boolean;
  isDiniHari: boolean;
  isMalam: boolean;
  waktuLabel: 'Malam' | 'Dini hari' | 'Siang';
  hariIndo: string;
  hariIslamicIndo: string;
  hariLabelPesantren: string;
  hariArab: string;
  formattedLatin: string;
  formattedMalamLatin: string;
  formattedArab: string;
  formattedFullArab: string;
}

export interface JadwalHijriyahMatcherInput {
  aktif?: number | boolean;
  bulan_hijriyah: number;
  pola_tanggal?: 'semua' | 'spesifik' | 'rentang' | 'ganjil' | 'genap';
  daftar_tanggal?: string | null;
  tgl_mulai?: number | null;
  tgl_selesai?: number | null;
  filter_hari?: string | null;
  waktu_bagian?: 'malam' | 'dini_hari' | 'siang' | 'bebas';
}

export const NAMA_BULAN_HIJRIYAH_LATIN: string[];
export const NAMA_BULAN_HIJRIYAH_ARAB: string[];
export const HARI_INDO: string[];
export const HARI_ARAB: string[];
export const BULAN_MASEHI: string[];

export function toArabicDigits(input: string | number): string;
export function parseDateParts(dateStr: string): { year: number; month: number; day: number } | null;
export function addDaysToIsoDate(dateStr: string, days: number): string;
export function diffIsoDays(dateA: string, dateB: string): number;
export function getWeekdayIndexFromIso(dateStr: string): number;
export function parseTimeToMinutes(timeStr: string): number | null;
export function formatMinutesToHHMM(totalMinutes: number): string;
export function getWibDateTime(nowInput?: Date | number | string): {
  dateStr: string;
  timeStr: string;
  timeHHMM: string;
  minutes: number;
  seconds: number;
  weekdayIndex: number;
  weekdayName: string;
};
export function calculateMaghribTime(options: {
  dateStr: string;
  lat?: string | number | null;
  lng?: string | number | null;
  tzOffsetHours?: number;
  ihtiyathMinutes?: number;
  elevationM?: number;
  autoMaghrib?: boolean;
  fallbackTime?: string;
}): MaghribResult;
export function getUmmulQuraHijri(dateStr: string): { year: number; month: number; day: number };
export function solarDateToHijri(
  effectiveDateStr: string,
  anchors?: HijriAnchor[],
  offsetHari?: number
): {
  tahunH: number;
  bulanH: number;
  tanggalH: number;
  sumberKalender: 'anchor' | 'umalqura';
  anchorSumber: string | null;
};
export function hijriToSolarDate(
  tahunH: number,
  bulanH: number,
  tanggalH: number,
  anchors?: HijriAnchor[],
  offsetHari?: number
): string | null;
export function resolveHijriDate(options?: {
  now?: Date | number | string;
  dateStr?: string;
  timeStr?: string;
  lat?: string | number | null;
  lng?: string | number | null;
  tzOffsetHours?: number;
  ihtiyathMinutes?: number;
  elevationM?: number;
  autoMaghrib?: boolean;
  fallbackMaghrib?: string;
  offsetHari?: number;
  anchors?: HijriAnchor[];
}): ResolvedHijriDate;
export function isJadwalHijriyahMatch(
  jadwal: JadwalHijriyahMatcherInput,
  hijriDate: ResolvedHijriDate
): boolean;
export function normalizeHariName(raw: string): string;
