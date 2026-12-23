import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { ensureHijriDB } from '@/lib/ensureHijriDB';
import {
  calculateMaghribTime,
  getWibDateTime,
  isJadwalHijriyahMatch,
  loadHijriSystemConfig,
  resolveHijriDate,
  type HijriSystemConfig,
  type ResolvedHijriDate,
} from '@/lib/hijriCalendar';

export type ScheduleMode = 'normal' | 'libur' | 'override';

export interface ActivePeriodeInfo {
  id: number;
  nama_periode: string;
  aktif: number;
  mode_batas: 'hijriyah' | 'masehi' | 'manual';
  tahun_hijriyah: number | null;
  bulan_hijriyah: number | null;
  tgl_h_mulai: number | null;
  tgl_h_selesai: number | null;
  tgl_m_mulai: string | null;
  tgl_m_selesai: string | null;
  madin_mode: ScheduleMode;
  quran_mode: ScheduleMode;
  kegiatan_mode: ScheduleMode;
  hijriyah_aktif: number;
  catatan: string | null;
}

export interface RegulerOverrideRow {
  id: number;
  periode_id: number;
  tipe: 'madin' | 'quran' | 'kegiatan';
  jadwal_id: number;
  is_libur: number;
  jam_mulai_override: string | null;
  jam_selesai_override: string | null;
  hari_override: string | null;
  keterangan: string | null;
}

export interface ResolvedRegulerSchedule {
  jadwal_id: number;
  tipe: 'madin' | 'quran' | 'kegiatan';
  hari: string;
  hari_asli: string;
  jam_mulai: string;
  jam_selesai: string;
  jam_mulai_asli: string;
  jam_selesai_asli: string;
  mata_pelajaran: string;
  kelas_id: number;
  nama_kelas: string;
  guru_id: number | null;
  guru_nama: string;
  guru_whatsapp: string;
  user_id?: number | null;
  is_libur: boolean;
  is_override: boolean;
  periode_id: number | null;
  periode_nama: string | null;
  override_keterangan: string | null;
  hijri_slot: ResolvedHijriDate;
}

export interface ResolvedHijriyahSchedule {
  jadwal_id: number;
  tipe: 'hijriyah';
  nama_kegiatan: string;
  mata_pelajaran: string;
  kategori: string;
  bulan_hijriyah: number;
  pola_tanggal: string;
  daftar_tanggal: string | null;
  tgl_mulai: number | null;
  tgl_selesai: number | null;
  filter_hari: string | null;
  waktu_bagian: string;
  jam_mulai: string;
  jam_selesai: string;
  lintas_maghrib: number;
  target_tipe: 'semua_santri' | 'asrama' | 'kamar' | 'kelas_madin' | 'kelas_quran' | 'guru_only';
  target_id: string | null;
  target_label: string;
  nama_kelas: string;
  guru_id: number | null;
  guru_nama: string;
  guru_whatsapp: string;
  user_id?: number | null;
  tempat: string | null;
  wajib_absen_santri: number;
  wajib_absen_guru: number;
  kirim_pengingat: number;
  auto_alpha: number;
  keterangan: string | null;
  hari: string;
  hijri_slot: ResolvedHijriDate;
}

export interface EffectiveSchedulesBundle {
  dateStr: string;
  timeStr: string;
  hariMasehi: string;
  maghribTime: string;
  maghribSource: 'astronomical' | 'fallback';
  hijriNow: ResolvedHijriDate;
  hijriSiang: ResolvedHijriDate;
  hijriMalam: ResolvedHijriDate;
  activePeriode: ActivePeriodeInfo | null;
  madin: ResolvedRegulerSchedule[];
  quran: ResolvedRegulerSchedule[];
  kegiatan: ResolvedRegulerSchedule[];
  hijriyah: ResolvedHijriyahSchedule[];
  config: HijriSystemConfig;
}

function normalizeTimeHHMMSS(raw: string | null | undefined, fallback = '00:00:00'): string {
  if (!raw) return fallback;
  const s = String(raw).trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{2}:\d{2}$/.test(s)) return `${s}:00`;
  return fallback;
}

function isPeriodeMatchingHijriDate(periode: ActivePeriodeInfo, hijri: ResolvedHijriDate): boolean {
  if (periode.mode_batas === 'manual') return true;
  if (periode.mode_batas === 'masehi') {
    const start = periode.tgl_m_mulai ? String(periode.tgl_m_mulai).slice(0, 10) : '';
    const end = periode.tgl_m_selesai ? String(periode.tgl_m_selesai).slice(0, 10) : '';
    if (start && hijri.tanggalMasehi < start) return false;
    if (end && hijri.tanggalMasehi > end) return false;
    return true;
  }
  // mode_batas === 'hijriyah'
  if (periode.tahun_hijriyah && Number(periode.tahun_hijriyah) !== hijri.tahunH) return false;
  if (periode.bulan_hijriyah && Number(periode.bulan_hijriyah) !== hijri.bulanH) return false;
  const minTgl = periode.tgl_h_mulai ? Number(periode.tgl_h_mulai) : 1;
  const maxTgl = periode.tgl_h_selesai ? Number(periode.tgl_h_selesai) : 30;
  return hijri.tanggalH >= minTgl && hijri.tanggalH <= maxTgl;
}

/**
 * Mengambil label manusiawi untuk target_tipe / target_id pada jadwal_hijriyah.
 */
export async function buildHijriTargetLabelMap(): Promise<{
  asrama: Set<string>;
  kamar: Map<string, string>;
  kelasMadin: Map<string, string>;
  kelasQuran: Map<string, string>;
}> {
  const asrama = new Set<string>();
  const kamar = new Map<string, string>();
  const kelasMadin = new Map<string, string>();
  const kelasQuran = new Map<string, string>();

  try {
    const [kamarRows] = await pool.execute<RowDataPacket[]>('SELECT kamar_id, nama_kamar, nama_asrama FROM kamar');
    for (const r of kamarRows) {
      kamar.set(String(r.kamar_id), String(r.nama_kamar || `Kamar ${r.kamar_id}`));
      if (r.nama_asrama) asrama.add(String(r.nama_asrama));
    }
  } catch {}
  try {
    const [mRows] = await pool.execute<RowDataPacket[]>('SELECT kelas_id, nama_kelas FROM kelas_madin');
    for (const r of mRows) kelasMadin.set(String(r.kelas_id), String(r.nama_kelas || `Madin ${r.kelas_id}`));
  } catch {}
  try {
    const [qRows] = await pool.execute<RowDataPacket[]>('SELECT id, nama_kelas FROM kelas_quran');
    for (const r of qRows) kelasQuran.set(String(r.id), String(r.nama_kelas || `Qur'an ${r.id}`));
  } catch {}

  return { asrama, kamar, kelasMadin, kelasQuran };
}

export function formatHijriTargetLabel(
  targetTipe: string,
  targetId: string | null | undefined,
  maps: Awaited<ReturnType<typeof buildHijriTargetLabelMap>>,
  tempat?: string | null
): string {
  const tid = String(targetId || '').trim();
  if (targetTipe === 'semua_santri') return tempat ? `Semua Santri (${tempat})` : 'Semua Santri';
  if (targetTipe === 'guru_only') return 'Khusus Dewan Guru';
  if (targetTipe === 'asrama') return tid || 'Asrama';
  if (targetTipe === 'kamar') return maps.kamar.get(tid) || `Kamar #${tid}`;
  if (targetTipe === 'kelas_madin') return maps.kelasMadin.get(tid) || `Kelas Madin #${tid}`;
  if (targetTipe === 'kelas_quran') return maps.kelasQuran.get(tid) || `Kelas Al-Qur'an #${tid}`;
  return tempat || 'Peserta';
}

/**
 * Helper SQL WHERE untuk mengambil santri sasaran dari jadwal_hijriyah.
 * Digunakan seragam oleh absen/input, absen/quick-verify, dan auto-alpha.
 */
export function buildStudentWhereForHijriTarget(
  targetTipe: string,
  targetId: string | null | undefined
): { whereSql: string; params: any[]; isGuruOnly: boolean } {
  const tid = String(targetId || '').trim();
  if (targetTipe === 'guru_only') {
    return { whereSql: '0 = 1', params: [], isGuruOnly: true };
  }
  if (targetTipe === 'asrama' && tid) {
    return {
      whereSql: 'm.kamar_id IN (SELECT kamar_id FROM kamar WHERE nama_asrama = ?)',
      params: [tid],
      isGuruOnly: false,
    };
  }
  if (targetTipe === 'kamar' && tid) {
    return { whereSql: 'm.kamar_id = ?', params: [tid], isGuruOnly: false };
  }
  if (targetTipe === 'kelas_madin' && tid) {
    return {
      whereSql: '(m.kelas_madin_id = ? OR m.kelas_madin_2_id = ?)',
      params: [tid, tid],
      isGuruOnly: false,
    };
  }
  if (targetTipe === 'kelas_quran' && tid) {
    return { whereSql: 'm.kelas_quran_id = ?', params: [tid], isGuruOnly: false };
  }
  // Default: semua_santri (yang aktif/terdaftar)
  return { whereSql: '1 = 1', params: [], isGuruOnly: false };
}

/**
 * Single source of truth untuk seluruh jadwal efektif pada (tanggalMasehi, jamWIB).
 * Menerapkan:
 * - Pergantian tanggal Hijriyah otomatis setelah Maghrib (koordinat lat_pesantren/lng_pesantren)
 * - Mode periode khusus (mis. Ramadhan: madin libur total, quran jam override, kegiatan normal/override)
 * - Jadwal Hijriyah setahun penuh (jadwal_hijriyah)
 */
export async function resolveEffectiveSchedules(options?: {
  dateStr?: string;
  timeStr?: string;
  includeDisabledReguler?: boolean;
  config?: HijriSystemConfig;
}): Promise<EffectiveSchedulesBundle> {
  await ensureHijriDB();
  const wibNow = getWibDateTime();
  const dateStr = options?.dateStr && /^\d{4}-\d{2}-\d{2}$/.test(options.dateStr) ? options.dateStr : wibNow.dateStr;
  const timeStr = options?.timeStr ? normalizeTimeHHMMSS(options.timeStr, wibNow.timeStr) : wibNow.timeStr;
  const config = options?.config || (await loadHijriSystemConfig());

  const maghribInfo = calculateMaghribTime({
    dateStr,
    lat: config.lat,
    lng: config.lng,
    autoMaghrib: config.autoMaghrib,
    ihtiyathMinutes: config.ihtiyathMinutes,
    fallbackTime: config.fallbackMaghrib,
  });

  const makeHijri = (t: string) =>
    resolveHijriDate({
      dateStr,
      timeStr: t,
      lat: config.lat,
      lng: config.lng,
      autoMaghrib: config.autoMaghrib,
      ihtiyathMinutes: config.ihtiyathMinutes,
      fallbackMaghrib: config.fallbackMaghrib,
      offsetHari: config.offsetHari,
      anchors: config.anchors,
    });

  const hijriNow = makeHijri(timeStr);
  const hijriSiang = makeHijri('10:00');
  const hijriMalam = makeHijri('20:00');
  const hariMasehi = hijriNow.hariIndo;

  // 1. Ambil seluruh periode aktif
  let activePeriodes: ActivePeriodeInfo[] = [];
  try {
    const [pRows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, nama_periode, aktif, mode_batas, tahun_hijriyah, bulan_hijriyah,
              tgl_h_mulai, tgl_h_selesai,
              DATE_FORMAT(tgl_m_mulai, '%Y-%m-%d') AS tgl_m_mulai,
              DATE_FORMAT(tgl_m_selesai, '%Y-%m-%d') AS tgl_m_selesai,
              madin_mode, quran_mode, kegiatan_mode, hijriyah_aktif, catatan
       FROM jadwal_periode_khusus
       WHERE aktif = 1
       ORDER BY id DESC`
    );
    activePeriodes = pRows as ActivePeriodeInfo[];
  } catch (err) {
    console.warn('[resolveEffectiveSchedules] Gagal memuat jadwal_periode_khusus:', err);
  }

  // Ambil periode yang cocok dengan siang atau malam hari ini
  const matchedPeriodes = activePeriodes.filter(
    (p) => isPeriodeMatchingHijriDate(p, hijriNow) || isPeriodeMatchingHijriDate(p, hijriSiang) || isPeriodeMatchingHijriDate(p, hijriMalam)
  );
  const activePeriode = matchedPeriodes[0] || null;

  // 2. Ambil override untuk periode yang cocok
  const overrideMap = new Map<string, RegulerOverrideRow>();
  if (matchedPeriodes.length > 0) {
    const pIds = matchedPeriodes.map((p) => Number(p.id)).filter(Boolean);
    if (pIds.length > 0) {
      try {
        const [oRows] = await pool.query<RowDataPacket[]>(
          `SELECT id, periode_id, tipe, jadwal_id, is_libur, jam_mulai_override, jam_selesai_override, hari_override, keterangan
           FROM jadwal_reguler_override
           WHERE periode_id IN (${pIds.map(() => '?').join(',')})`,
          pIds
        );
        for (const r of oRows as RegulerOverrideRow[]) {
          const key = `${r.periode_id}_${r.tipe}_${r.jadwal_id}`;
          overrideMap.set(key, r);
        }
      } catch (err) {
        console.warn('[resolveEffectiveSchedules] Gagal memuat jadwal_reguler_override:', err);
      }
    }
  }

  // 3. Helper terapkan mode periode & override per baris jadwal reguler
  const applyRegulerRows = (rows: any[], tipe: 'madin' | 'quran' | 'kegiatan'): ResolvedRegulerSchedule[] => {
    const result: ResolvedRegulerSchedule[] = [];
    for (const row of rows) {
      const jamMulaiAsli = normalizeTimeHHMMSS(row.jam_mulai);
      const jamSelesaiAsli = normalizeTimeHHMMSS(row.jam_selesai);
      const hariAsli = String(row.hari || hariMasehi);

      // Cari periode aktif yang relevan untuk slot ini (evaluasi memakai jam_mulai asli)
      const hijriSlotInitial = makeHijri(jamMulaiAsli);
      const slotPeriode = matchedPeriodes.find((p) => isPeriodeMatchingHijriDate(p, hijriSlotInitial)) || null;
      const ov = slotPeriode ? overrideMap.get(`${slotPeriode.id}_${tipe}_${row.jadwal_id}`) : undefined;

      // Cek apakah jadwal ini memang jatuh pada hariMasehi (mempertimbangkan hari_override)
      const effectiveHari = ov?.hari_override ? String(ov.hari_override) : hariAsli;
      if (effectiveHari !== hariMasehi) continue;

      let isLibur = false;
      let isOverride = false;
      let jamMulai = jamMulaiAsli;
      let jamSelesai = jamSelesaiAsli;
      let overrideKet: string | null = ov?.keterangan || null;

      if (slotPeriode) {
        const mode: ScheduleMode =
          tipe === 'madin' ? slotPeriode.madin_mode : tipe === 'quran' ? slotPeriode.quran_mode : slotPeriode.kegiatan_mode;

        if (mode === 'libur') {
          // Kecuali override eksplisit menyatakan tidak libur? Default: libur total!
          isLibur = true;
          isOverride = true;
          if (!overrideKet) overrideKet = `Libur (${slotPeriode.nama_periode})`;
        } else if (ov) {
          if (Number(ov.is_libur) === 1) {
            isLibur = true;
            isOverride = true;
            if (!overrideKet) overrideKet = `Libur khusus (${slotPeriode.nama_periode})`;
          } else {
            if (ov.jam_mulai_override) {
              jamMulai = normalizeTimeHHMMSS(ov.jam_mulai_override, jamMulaiAsli);
              isOverride = true;
            }
            if (ov.jam_selesai_override) {
              jamSelesai = normalizeTimeHHMMSS(ov.jam_selesai_override, jamSelesaiAsli);
              isOverride = true;
            }
            if (ov.hari_override && ov.hari_override !== hariAsli) {
              isOverride = true;
            }
          }
        }
      }

      if (isLibur && !options?.includeDisabledReguler) continue;

      const hijriSlot = makeHijri(jamMulai);
      result.push({
        jadwal_id: Number(row.jadwal_id),
        tipe,
        hari: effectiveHari,
        hari_asli: hariAsli,
        jam_mulai: jamMulai,
        jam_selesai: jamSelesai,
        jam_mulai_asli: jamMulaiAsli,
        jam_selesai_asli: jamSelesaiAsli,
        mata_pelajaran: String(row.mata_pelajaran || ''),
        kelas_id: Number(row.kelas_id || 0),
        nama_kelas: String(row.nama_kelas || ''),
        guru_id: row.guru_id ? Number(row.guru_id) : null,
        guru_nama: String(row.guru_nama || 'Tanpa Nama'),
        guru_whatsapp: String(row.guru_whatsapp || ''),
        user_id: row.user_id ? Number(row.user_id) : null,
        is_libur: isLibur,
        is_override: isOverride,
        periode_id: slotPeriode ? Number(slotPeriode.id) : null,
        periode_nama: slotPeriode ? slotPeriode.nama_periode : null,
        override_keterangan: overrideKet,
        hijri_slot: hijriSlot,
      });
    }
    return result.sort((a, b) => a.jam_mulai.localeCompare(b.jam_mulai));
  };

  // Query jadwal reguler (termasuk baris yang punya hari_override = hariMasehi)
  const overriddenIdsByTipe: Record<'madin' | 'quran' | 'kegiatan', number[]> = {
    madin: [],
    quran: [],
    kegiatan: [],
  };
  for (const ov of overrideMap.values()) {
    if (ov.hari_override === hariMasehi) {
      overriddenIdsByTipe[ov.tipe].push(Number(ov.jadwal_id));
    }
  }

  const extraWhere = (pkCol: string, ids: number[]) =>
    ids.length > 0 ? `OR ${pkCol} IN (${ids.map(() => '?').join(',')})` : '';

  const [madinRows] = await pool.query<RowDataPacket[]>(
    `SELECT j.jadwal_id, j.hari, j.jam_mulai, j.jam_selesai, j.mata_pelajaran,
            j.kelas_madin_id AS kelas_id, m.nama_kelas,
            j.guru_id, g.nama AS guru_nama, g.no_hp AS guru_whatsapp, g.user_id
     FROM jadwal_madin j
     JOIN kelas_madin m ON j.kelas_madin_id = m.kelas_id
     LEFT JOIN guru g ON j.guru_id = g.guru_id
     WHERE j.hari = ? ${extraWhere('j.jadwal_id', overriddenIdsByTipe.madin)}`,
    [hariMasehi, ...overriddenIdsByTipe.madin]
  );

  const [quranRows] = await pool.query<RowDataPacket[]>(
    `SELECT j.id AS jadwal_id, j.hari, j.jam_mulai, j.jam_selesai, j.mata_pelajaran,
            j.kelas_quran_id AS kelas_id, q.nama_kelas,
            j.guru_id, g.nama AS guru_nama, g.no_hp AS guru_whatsapp, g.user_id
     FROM jadwal_quran j
     JOIN kelas_quran q ON j.kelas_quran_id = q.id
     LEFT JOIN guru g ON j.guru_id = g.guru_id
     WHERE j.hari = ? ${extraWhere('j.id', overriddenIdsByTipe.quran)}`,
    [hariMasehi, ...overriddenIdsByTipe.quran]
  );

  const [kegiatanRows] = await pool.query<RowDataPacket[]>(
    `SELECT jk.kegiatan_id AS jadwal_id, jk.hari, jk.jam_mulai, jk.jam_selesai, jk.nama_kegiatan AS mata_pelajaran,
            jk.kamar_id AS kelas_id, k.nama_kamar AS nama_kelas,
            jk.guru_id, g.nama AS guru_nama, g.no_hp AS guru_whatsapp, g.user_id
     FROM jadwal_kegiatan jk
     JOIN kamar k ON jk.kamar_id = k.kamar_id
     LEFT JOIN guru g ON jk.guru_id = g.guru_id
     WHERE jk.hari = ? ${extraWhere('jk.kegiatan_id', overriddenIdsByTipe.kegiatan)}`,
    [hariMasehi, ...overriddenIdsByTipe.kegiatan]
  );

  const madin = applyRegulerRows(madinRows, 'madin');
  const quran = applyRegulerRows(quranRows, 'quran');
  const kegiatan = applyRegulerRows(kegiatanRows, 'kegiatan');

  // 4. Resolusi Jadwal Hijriyah (setahun penuh; evaluasi per slot dengan jam_mulai!)
  const hijriyah: ResolvedHijriyahSchedule[] = [];
  const bulanKandidat = Array.from(new Set([0, hijriSiang.bulanH, hijriMalam.bulanH]));
  const hijriDisabledByPeriode = matchedPeriodes.some((p) => Number(p.hijriyah_aktif) === 0);

  if (!hijriDisabledByPeriode) {
    try {
      const [hRows] = await pool.query<RowDataPacket[]>(
        `SELECT jh.*, g.nama AS guru_nama, g.no_hp AS guru_whatsapp, g.user_id
         FROM jadwal_hijriyah jh
         LEFT JOIN guru g ON jh.guru_id = g.guru_id
         WHERE jh.aktif = 1
           AND jh.bulan_hijriyah IN (${bulanKandidat.map(() => '?').join(',')})
         ORDER BY jh.jam_mulai ASC`,
        bulanKandidat
      );

      if (hRows.length > 0) {
        const targetMaps = await buildHijriTargetLabelMap();
        for (const row of hRows) {
          const jamMulai = normalizeTimeHHMMSS(row.jam_mulai);
          const jamSelesai = normalizeTimeHHMMSS(row.jam_selesai);
          // Gunakan jam_mulai agar sesi lintas Maghrib (mis. Buka Puasa 17:30-18:30) selalu konsisten!
          const hijriSlot = makeHijri(jamMulai);
          if (!isJadwalHijriyahMatch(row as any, hijriSlot)) continue;

          const targetLabel = formatHijriTargetLabel(row.target_tipe, row.target_id, targetMaps, row.tempat);
          hijriyah.push({
            jadwal_id: Number(row.id),
            tipe: 'hijriyah',
            nama_kegiatan: String(row.nama_kegiatan || ''),
            mata_pelajaran: String(row.nama_kegiatan || ''),
            kategori: String(row.kategori || 'ramadhan'),
            bulan_hijriyah: Number(row.bulan_hijriyah),
            pola_tanggal: String(row.pola_tanggal || 'semua'),
            daftar_tanggal: row.daftar_tanggal || null,
            tgl_mulai: row.tgl_mulai ? Number(row.tgl_mulai) : null,
            tgl_selesai: row.tgl_selesai ? Number(row.tgl_selesai) : null,
            filter_hari: row.filter_hari || null,
            waktu_bagian: String(row.waktu_bagian || 'bebas'),
            jam_mulai: jamMulai,
            jam_selesai: jamSelesai,
            lintas_maghrib: Number(row.lintas_maghrib || 0),
            target_tipe: row.target_tipe || 'semua_santri',
            target_id: row.target_id || null,
            target_label: targetLabel,
            nama_kelas: targetLabel,
            guru_id: row.guru_id ? Number(row.guru_id) : null,
            guru_nama: String(row.guru_nama || 'Tanpa Nama'),
            guru_whatsapp: String(row.guru_whatsapp || ''),
            user_id: row.user_id ? Number(row.user_id) : null,
            tempat: row.tempat || null,
            wajib_absen_santri: Number(row.wajib_absen_santri ?? 1),
            wajib_absen_guru: Number(row.wajib_absen_guru ?? 1),
            kirim_pengingat: Number(row.kirim_pengingat ?? 1),
            auto_alpha: Number(row.auto_alpha ?? 0),
            keterangan: row.keterangan || null,
            hari: hijriSlot.hariLabelPesantren,
            hijri_slot: hijriSlot,
          });
        }
      }
    } catch (err) {
      console.warn('[resolveEffectiveSchedules] Gagal memuat jadwal_hijriyah:', err);
    }
  }

  return {
    dateStr,
    timeStr,
    hariMasehi,
    maghribTime: maghribInfo.timeStr,
    maghribSource: maghribInfo.source,
    hijriNow,
    hijriSiang,
    hijriMalam,
    activePeriode,
    madin,
    quran,
    kegiatan,
    hijriyah,
    config,
  };
}
