import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import {
  AutoSyncTypeConfig,
  BahasaBell,
  BellAutoSyncConfig,
  BellRoutineRecord,
  BellTargetRole,
  buildCombinedTtsText,
  getAutoSyncTextsForLang,
  getBellDefaultTexts,
  getBellTipeLabel,
  getBellTipeShort,
  getWibParts,
  hhmmToMinutes,
  JenisSuaraBell,
  minutesToHHmm,
  ModeSuaraId,
  NadaBelId,
  normalizeAsramaName,
  renderBellTemplate,
  TtsSegment,
} from './bellChimes';
import {
  ensurePanggilanRutinDB,
  getBellAutoSyncConfig,
  isModeLiburActive,
  mapRowToBellRoutine,
} from './ensurePanggilanRutinDB';
import { sendBellPushNotification } from './sendBellPush';

export interface ResolvedBellEntry {
  rutin_key: string;
  sumber: 'custom' | 'auto';
  rutin_id?: number;
  label: string;
  tanggal: string;   // YYYY-MM-DD (WIB)
  jam: string;       // HH:mm (WIB)
  trigger_epoch_ms: number;
  ikuti_mode_libur: boolean;
  mode_suara: ModeSuaraId;
  nada_bel: NadaBelId;
  teks_panggilan: string;
  bahasa: BahasaBell;
  segmen_tts?: TtsSegment[];
  jenis_suara: JenisSuaraBell;
  pengulangan: number;
  volume: number;
  rate: number;
  target_asrama: string[];
  kirim_toa: boolean;
  kirim_push: boolean;
  target_roles: BellTargetRole[];
}

export interface ImportedScheduleCandidate {
  key: string;
  tipe: 'madin' | 'quran' | 'kegiatan';
  label_tipe: string;
  event: 'mulai' | 'selesai';
  jam: string;
  hari: string[];
  kelas_list: string[];
  jumlah_kelas: number;
  suggested_label: string;
  suggested_text: string;
  suggested_nada: NadaBelId;
}

function buildEpochMsWib(tanggal: string, jam: string): number {
  const parsed = Date.parse(`${tanggal}T${jam}:00+07:00`);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

interface RawScheduleSlot {
  tipe: 'madin' | 'quran' | 'kegiatan';
  hari: string;
  jam_mulai: string;
  jam_selesai: string;
  tempat: string;
}

async function fetchRawSchedulesForDay(hariDb: string): Promise<RawScheduleSlot[]> {
  const results: RawScheduleSlot[] = [];
  const hariVariants = hariDb === 'Ahad' ? ['Ahad', 'Minggu'] : [hariDb];
  const ph = hariVariants.map(() => '?').join(',');

  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT j.hari, j.jam_mulai, j.jam_selesai, COALESCE(k.nama_kelas, '') as tempat
       FROM jadwal_madin j
       LEFT JOIN kelas_madin k ON j.kelas_madin_id = k.kelas_id
       WHERE j.hari IN (${ph})`,
      hariVariants
    );
    for (const r of rows) {
      if (r.jam_mulai && r.jam_selesai) {
        results.push({
          tipe: 'madin',
          hari: hariDb,
          jam_mulai: String(r.jam_mulai).slice(0, 5),
          jam_selesai: String(r.jam_selesai).slice(0, 5),
          tempat: String(r.tempat || '').trim(),
        });
      }
    }
  } catch {
    // Non-fatal
  }

  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT j.hari, j.jam_mulai, j.jam_selesai, COALESCE(k.nama_kelas, '') as tempat
       FROM jadwal_quran j
       LEFT JOIN kelas_quran k ON j.kelas_quran_id = k.id
       WHERE j.hari IN (${ph})`,
      hariVariants
    );
    for (const r of rows) {
      if (r.jam_mulai && r.jam_selesai) {
        results.push({
          tipe: 'quran',
          hari: hariDb,
          jam_mulai: String(r.jam_mulai).slice(0, 5),
          jam_selesai: String(r.jam_selesai).slice(0, 5),
          tempat: String(r.tempat || '').trim(),
        });
      }
    }
  } catch {
    // Non-fatal
  }

  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT jk.hari, jk.jam_mulai, jk.jam_selesai, COALESCE(k.nama_kamar, '') as tempat
       FROM jadwal_kegiatan jk
       LEFT JOIN kamar k ON jk.kamar_id = k.kamar_id
       WHERE jk.hari IN (${ph})`,
      hariVariants
    );
    for (const r of rows) {
      if (r.jam_mulai && r.jam_selesai) {
        results.push({
          tipe: 'kegiatan',
          hari: hariDb,
          jam_mulai: String(r.jam_mulai).slice(0, 5),
          jam_selesai: String(r.jam_selesai).slice(0, 5),
          tempat: String(r.tempat || '').trim(),
        });
      }
    }
  } catch {
    // Non-fatal
  }

  return results;
}

/**
 * Mengambil seluruh daftar jam unik dari jadwal_madin, jadwal_quran, dan jadwal_kegiatan
 * untuk fitur tombol "Impor Jam Unik" di halaman kelola Bell Madrasah.
 */
export async function getUniqueImportCandidates(
  bahasa: BahasaBell = 'id'
): Promise<ImportedScheduleCandidate[]> {
  const groupMap = new Map<
    string,
    {
      tipe: 'madin' | 'quran' | 'kegiatan';
      event: 'mulai' | 'selesai';
      jam: string;
      hariSet: Set<string>;
      kelasSet: Set<string>;
    }
  >();

  const register = (
    tipe: 'madin' | 'quran' | 'kegiatan',
    event: 'mulai' | 'selesai',
    rawHari: string,
    rawJam: string,
    rawTempat: string
  ) => {
    const jam = String(rawJam || '').slice(0, 5);
    if (!/^\d{2}:\d{2}$/.test(jam)) return;
    const hari = rawHari === 'Minggu' ? 'Ahad' : String(rawHari || '').trim();
    const key = `${tipe}_${event}_${jam}`;
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        tipe,
        event,
        jam,
        hariSet: new Set(),
        kelasSet: new Set(),
      });
    }
    const g = groupMap.get(key)!;
    if (hari) g.hariSet.add(hari);
    if (rawTempat.trim()) g.kelasSet.add(rawTempat.trim());
  };

  try {
    const [madin] = await pool.query<RowDataPacket[]>(
      `SELECT j.hari, j.jam_mulai, j.jam_selesai, COALESCE(k.nama_kelas, '') as tempat
       FROM jadwal_madin j LEFT JOIN kelas_madin k ON j.kelas_madin_id = k.kelas_id`
    );
    for (const r of madin) {
      register('madin', 'mulai', r.hari, r.jam_mulai, r.tempat);
      register('madin', 'selesai', r.hari, r.jam_selesai, r.tempat);
    }
  } catch { /* non-fatal */ }

  try {
    const [quran] = await pool.query<RowDataPacket[]>(
      `SELECT j.hari, j.jam_mulai, j.jam_selesai, COALESCE(k.nama_kelas, '') as tempat
       FROM jadwal_quran j LEFT JOIN kelas_quran k ON j.kelas_quran_id = k.id`
    );
    for (const r of quran) {
      register('quran', 'mulai', r.hari, r.jam_mulai, r.tempat);
      register('quran', 'selesai', r.hari, r.jam_selesai, r.tempat);
    }
  } catch { /* non-fatal */ }

  try {
    const [kegiatan] = await pool.query<RowDataPacket[]>(
      `SELECT jk.hari, jk.jam_mulai, jk.jam_selesai, COALESCE(k.nama_kamar, '') as tempat
       FROM jadwal_kegiatan jk LEFT JOIN kamar k ON jk.kamar_id = k.kamar_id`
    );
    for (const r of kegiatan) {
      register('kegiatan', 'mulai', r.hari, r.jam_mulai, r.tempat);
      register('kegiatan', 'selesai', r.hari, r.jam_selesai, r.tempat);
    }
  } catch { /* non-fatal */ }

  const dayOrder = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Ahad'];

  return Array.from(groupMap.entries())
    .map(([key, g]) => {
      const hariSorted = Array.from(g.hariSet).sort(
        (a, b) => dayOrder.indexOf(a) - dayOrder.indexOf(b)
      );
      const kelasList = Array.from(g.kelasSet).sort((a, b) => a.localeCompare(b, 'id'));
      const shortTipe = getBellTipeShort(g.tipe, 'id');
      const labelTipe = getBellTipeLabel(g.tipe, 'id');
      const isStart = g.event === 'mulai';

      const suggested_label = isStart
        ? `Bell Masuk ${shortTipe} (${g.jam})`
        : `Bell Selesai ${shortTipe} (${g.jam})`;

      const defaultTemplates = getBellDefaultTexts(g.tipe, bahasa);
      const suggested_text = renderBellTemplate(
        isStart ? defaultTemplates.teks_mulai : defaultTemplates.teks_selesai,
        {
          tipe: g.tipe,
          jam: g.jam,
          menit: 0,
          kelasList,
          jumlahKelas: kelasList.length,
        },
        bahasa
      );

      const suggested_nada: NadaBelId = isStart
        ? (g.tipe === 'madin' ? 'madrasah_klasik' : g.tipe === 'quran' ? 'chime_default' : 'genta_pesantren')
        : 'ding_dong';

      return {
        key,
        tipe: g.tipe,
        label_tipe: labelTipe,
        event: g.event,
        jam: g.jam,
        hari: hariSorted,
        kelas_list: kelasList,
        jumlah_kelas: kelasList.length,
        suggested_label,
        suggested_text,
        suggested_nada,
      };
    })
    .sort((a, b) => a.jam.localeCompare(b.jam) || a.tipe.localeCompare(b.tipe) || a.event.localeCompare(b.event));
}

/**
 * Menyusun seluruh entri bell efektif untuk 1 tanggal WIB tertentu (gabungan kustom + auto-sync).
 */
export async function resolveBellEntriesForDate(
  refDate: Date,
  options?: {
    filterAsrama?: string | null;
    onlyEnabled?: boolean;
    cachedAutoConfig?: BellAutoSyncConfig;
    cachedModeLibur?: boolean;
  }
): Promise<ResolvedBellEntry[]> {
  await ensurePanggilanRutinDB();

  const { tanggal, hari } = getWibParts(refDate);
  const autoConfig = options?.cachedAutoConfig ?? (await getBellAutoSyncConfig());
  const modeLibur = options?.cachedModeLibur ?? (await isModeLiburActive());
  const onlyEnabled = options?.onlyEnabled !== false;

  const [routineRows] = await pool.execute<RowDataPacket[]>(
    `SELECT * FROM panggilan_rutin ${onlyEnabled ? 'WHERE aktif = 1' : ''} ORDER BY jam ASC, urutan ASC, id ASC`
  );

  const customEntries: ResolvedBellEntry[] = [];
  const customTimes = new Set<string>();

  for (const r of routineRows) {
    const rec = mapRowToBellRoutine(r);
    if (onlyEnabled && !rec.aktif) continue;
    if (rec.hari.length > 0 && !rec.hari.includes(hari)) continue;
    if (onlyEnabled && modeLibur && rec.ikuti_mode_libur) continue;

    customTimes.add(rec.jam);
    customEntries.push({
      rutin_key: `rutin_${rec.id}`,
      sumber: 'custom',
      rutin_id: rec.id,
      label: rec.label,
      tanggal,
      jam: rec.jam,
      trigger_epoch_ms: buildEpochMsWib(tanggal, rec.jam),
      ikuti_mode_libur: rec.ikuti_mode_libur,
      mode_suara: rec.mode_suara,
      nada_bel: rec.nada_bel,
      teks_panggilan: rec.mode_suara === 'bell_only' ? '' : rec.teks_panggilan.trim(),
      bahasa: rec.bahasa,
      segmen_tts: rec.mode_suara === 'bell_only' ? [] : (rec.segmen_tts || []),
      jenis_suara: rec.jenis_suara,
      pengulangan: rec.pengulangan,
      volume: rec.volume,
      rate: rec.rate,
      target_asrama: rec.target_asrama,
      kirim_toa: rec.kirim_toa,
      kirim_push: rec.kirim_push,
      target_roles: rec.target_roles,
    });
  }

  // Auto-sync dari jadwal_madin / jadwal_quran / jadwal_kegiatan
  const autoEntries: ResolvedBellEntry[] = [];
  if (autoConfig.aktif && (!onlyEnabled || !modeLibur || !autoConfig.ikuti_mode_libur)) {
    const rawSlots = await fetchRawSchedulesForDay(hari);

    const buildForType = (
      tipe: 'madin' | 'quran' | 'kegiatan',
      cfg: AutoSyncTypeConfig
    ) => {
      if (!cfg.aktif) return;
      const typeSlots = rawSlots.filter((s) => s.tipe === tipe);
      if (typeSlots.length === 0) return;

      const byEventJam = new Map<
        string,
        { event: 'sebelum' | 'mulai' | 'selesai'; jam: string; kelasSet: Set<string>; refJam: string }
      >();

      const add = (event: 'sebelum' | 'mulai' | 'selesai', jam: string, refJam: string, tempat: string) => {
        if (!/^\d{2}:\d{2}$/.test(jam)) return;
        const mapKey = `${event}_${jam}`;
        if (!byEventJam.has(mapKey)) {
          byEventJam.set(mapKey, { event, jam, refJam, kelasSet: new Set() });
        }
        if (tempat) byEventJam.get(mapKey)!.kelasSet.add(tempat);
      };

      for (const s of typeSlots) {
        if (cfg.sebelum_menit > 0) {
          const m = hhmmToMinutes(s.jam_mulai) - cfg.sebelum_menit;
          if (m >= 0) {
            add('sebelum', minutesToHHmm(m), s.jam_mulai, s.tempat);
          }
        }
        if (cfg.mulai) {
          add('mulai', s.jam_mulai, s.jam_mulai, s.tempat);
        }
        if (cfg.selesai) {
          add('selesai', s.jam_selesai, s.jam_selesai, s.tempat);
        }
      }

      const shortTipe = getBellTipeShort(tipe, 'id');
      for (const g of byEventJam.values()) {
        if (autoConfig.lewati_jika_ada_kustom && customTimes.has(g.jam)) {
          continue;
        }
        const kelasList = Array.from(g.kelasSet);
        const nadaBel: NadaBelId =
          g.event === 'sebelum'
            ? cfg.nada_bel_sebelum
            : g.event === 'mulai'
            ? cfg.nada_bel_mulai
            : cfg.nada_bel_selesai;

        const rawTemplate =
          g.event === 'sebelum'
            ? cfg.teks_sebelum
            : g.event === 'mulai'
            ? cfg.teks_mulai
            : cfg.teks_selesai;

        const label =
          g.event === 'sebelum'
            ? `Persiapan ${shortTipe} (${cfg.sebelum_menit} mnt sebelum ${g.refJam})`
            : g.event === 'mulai'
            ? `Bell Masuk ${shortTipe} (${g.jam})`
            : `Bell Selesai ${shortTipe} (${g.jam})`;

        const bahasaOrder: BahasaBell[] =
          autoConfig.bahasa_list && autoConfig.bahasa_list.length > 0
            ? autoConfig.bahasa_list
            : [autoConfig.bahasa];

        const segments: TtsSegment[] =
          cfg.mode_suara === 'bell_only'
            ? []
            : bahasaOrder
                .map((lang) => {
                  const langTexts = getAutoSyncTextsForLang(cfg, tipe, lang, autoConfig.bahasa);
                  const langTpl =
                    g.event === 'sebelum'
                      ? langTexts.teks_sebelum
                      : g.event === 'mulai'
                      ? langTexts.teks_mulai
                      : langTexts.teks_selesai;
                  return {
                    bahasa: lang,
                    teks: renderBellTemplate(
                      langTpl,
                      {
                        tipe,
                        jam: g.event === 'sebelum' ? g.refJam : g.jam,
                        menit: cfg.sebelum_menit,
                        kelasList,
                        jumlahKelas: kelasList.length,
                      },
                      lang
                    ),
                  };
                })
                .filter((s) => s.teks.length > 0);

        const teks =
          cfg.mode_suara === 'bell_only'
            ? ''
            : buildCombinedTtsText(segments);

        autoEntries.push({
          rutin_key: `auto_${tipe}_${g.event}_${g.jam.replace(':', '')}`,
          sumber: 'auto',
          label,
          tanggal,
          jam: g.jam,
          trigger_epoch_ms: buildEpochMsWib(tanggal, g.jam),
          ikuti_mode_libur: autoConfig.ikuti_mode_libur,
          mode_suara: cfg.mode_suara,
          nada_bel: nadaBel,
          teks_panggilan: teks,
          bahasa: bahasaOrder[0] || autoConfig.bahasa,
          segmen_tts: segments.length > 1 ? segments : [],
          jenis_suara: autoConfig.jenis_suara,
          pengulangan: autoConfig.pengulangan,
          volume: autoConfig.volume,
          rate: autoConfig.rate,
          target_asrama: autoConfig.target_asrama,
          kirim_toa: autoConfig.kirim_toa,
          kirim_push: autoConfig.kirim_push,
          target_roles: autoConfig.target_roles,
        });
      }
    };

    buildForType('madin', autoConfig.madin);
    buildForType('quran', autoConfig.quran);
    buildForType('kegiatan', autoConfig.kegiatan);
  }

  let combined = [...customEntries, ...autoEntries].sort(
    (a, b) => a.trigger_epoch_ms - b.trigger_epoch_ms || a.label.localeCompare(b.label, 'id')
  );

  // Filter per asrama perangkat jika diminta (misal dari APK sync)
  if (options?.filterAsrama !== undefined && options.filterAsrama !== null) {
    const devAsramaNorm = normalizeAsramaName(options.filterAsrama);
    combined = combined.filter((entry) => {
      if (!entry.kirim_toa) return false;
      const targets = entry.target_asrama;
      if (!targets || targets.length === 0) return true; // semua asrama
      if (!devAsramaNorm) {
        // Perangkat TOA Umum: terima jika ada '__umum__' atau target kosong
        return targets.includes('__umum__');
      }
      return targets.some((t) => normalizeAsramaName(t) === devAsramaNorm);
    });
  }

  return combined;
}

/**
 * Mengubah daftar `target_asrama` menjadi daftar target konkret untuk fan-out 1 baris per TOA asrama.
 * Menghindari masalah 1 baris kosong hanya diklaim oleh 1 HP TOA.
 */
export async function expandFanoutAsramaTargets(targetAsrama: string[]): Promise<Array<string | null>> {
  const clean = (targetAsrama || []).map((s) => s.trim()).filter(Boolean);
  if (clean.length > 0) {
    const results: Array<string | null> = [];
    const seen = new Set<string>();
    for (const item of clean) {
      if (item === '__umum__') {
        if (!seen.has('__umum__')) {
          seen.add('__umum__');
          results.push(null);
        }
      } else {
        const key = normalizeAsramaName(item) || item.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          results.push(item);
        }
      }
    }
    return results.length > 0 ? results : [null];
  }

  // Kosong = semua TOA / semua asrama yang dikenal
  const byNorm = new Map<string, string>();
  const addKnown = (raw?: string | null) => {
    const val = String(raw || '').trim();
    if (!val || val.toLowerCase() === 'semua' || val.toLowerCase() === 'putra' || val.toLowerCase() === 'putri') return;
    const norm = normalizeAsramaName(val);
    if (!norm) return;
    if (!byNorm.has(norm)) {
      byNorm.set(norm, val.startsWith('Asrama ') ? val : `Asrama ${val}`);
    }
  };

  try {
    const [kamarRows] = await pool.execute<RowDataPacket[]>(
      `SELECT DISTINCT nama_asrama FROM kamar WHERE nama_asrama IS NOT NULL AND TRIM(nama_asrama) != ''`
    );
    kamarRows.forEach((r) => addKnown(r.nama_asrama));
  } catch { /* non-fatal */ }

  try {
    const [petugasRows] = await pool.execute<RowDataPacket[]>(
      `SELECT DISTINCT asrama FROM users
       WHERE role LIKE '%petugas_panggilan%' AND asrama IS NOT NULL AND TRIM(asrama) != ''`
    );
    petugasRows.forEach((r) => addKnown(r.asrama));
  } catch { /* non-fatal */ }

  let hasOnlineUmum = false;
  try {
    const [devRows] = await pool.execute<RowDataPacket[]>(
      `SELECT nama_asrama, last_seen FROM panggilan_devices
       WHERE last_seen >= DATE_SUB(NOW(), INTERVAL 24 HOUR)`
    );
    for (const r of devRows) {
      if (!r.nama_asrama || !String(r.nama_asrama).trim()) {
        // Hanya fan-out ke baris NULL bila ada TOA umum aktif dalam 5 menit terakhir,
        // supaya perangkat per-asrama tidak menerima duplikat.
        const lastSeenMs = new Date(r.last_seen).getTime();
        if (Date.now() - lastSeenMs <= 5 * 60 * 1000) {
          hasOnlineUmum = true;
        }
      } else {
        addKnown(r.nama_asrama);
      }
    }
  } catch { /* non-fatal */ }

  const out: Array<string | null> = Array.from(byNorm.values());
  if (hasOnlineUmum || out.length === 0) {
    out.push(null);
  }
  return out;
}

export async function dispatchBellEntry(
  entry: ResolvedBellEntry,
  opts?: { isTest?: boolean; pemanggilNama?: string }
): Promise<{
  skippedDuplicate: boolean;
  logId: number | null;
  toaInserted: number;
  pushSent: number;
  pushTargeted: number;
}> {
  await ensurePanggilanRutinDB();

  const isTest = Boolean(opts?.isTest);
  const execRutinKey = isTest
    ? `test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    : entry.rutin_key;

  // Anti-duplikat atomik via UNIQUE KEY (rutin_key, tanggal, jam)
  let logId: number | null = null;
  try {
    const [res]: any = await pool.execute(
      `INSERT INTO panggilan_rutin_log
        (rutin_key, tanggal, jam, label, sumber, nada_bel, mode_suara, teks_panggilan, target_asrama_list, target_roles)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        execRutinKey,
        entry.tanggal,
        entry.jam,
        entry.label,
        isTest ? 'test' : entry.sumber,
        entry.nada_bel,
        entry.mode_suara,
        entry.teks_panggilan || '',
        JSON.stringify(entry.target_asrama || []),
        JSON.stringify(entry.target_roles || []),
      ]
    );
    logId = Number(res.insertId || 0) || null;
  } catch (err: any) {
    if (err?.code === 'ER_DUP_ENTRY' && !isTest) {
      return { skippedDuplicate: true, logId: null, toaInserted: 0, pushSent: 0, pushTargeted: 0 };
    }
    throw err;
  }

  let toaInserted = 0;
  const fullRutinKey = isTest
    ? execRutinKey
    : `${entry.rutin_key}_${entry.tanggal}_${entry.jam}`;

  if (entry.kirim_toa) {
    const targets = await expandFanoutAsramaTargets(entry.target_asrama);
    const tipePanggilan = entry.sumber === 'auto' ? 'bell_auto' : 'bell_rutin';
    const textToStore = entry.mode_suara === 'bell_only' ? '' : (entry.teks_panggilan || '').trim();
    const segmenToStore =
      entry.mode_suara === 'bell_only' || !entry.segmen_tts || entry.segmen_tts.length <= 1
        ? null
        : JSON.stringify(entry.segmen_tts);
    const namaPemanggil = opts?.pemanggilNama || (entry.sumber === 'auto' ? 'Sinkron Jadwal Otomatis' : 'Sistem Bell Madrasah');

    for (const targetAsrama of targets) {
      try {
        await pool.execute(
          `INSERT INTO panggilan_santri
            (santri_id, santri_nama, santri_nama_panggilan, kamar_id, nama_kamar, nama_asrama,
             dipanggil_oleh, peran_pemanggil, nama_pemanggil, format_id, teks_panggilan, tujuan,
             pengulangan, bahasa, segmen_tts, jenis_suara, tipe_panggilan, nada_bel, mode_suara, volume, rate, rutin_key, status)
           VALUES (0, ?, ?, NULL, NULL, ?, 0, 'sistem_bell', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
          [
            entry.label,
            entry.label,
            targetAsrama,
            namaPemanggil,
            textToStore,
            `Bell ${entry.jam} WIB`,
            entry.pengulangan,
            entry.bahasa,
            segmenToStore,
            entry.jenis_suara,
            tipePanggilan,
            entry.nada_bel,
            entry.mode_suara,
            entry.volume,
            entry.rate,
            fullRutinKey,
          ]
        );
        toaInserted++;
      } catch (insertErr) {
        console.error('[dispatchBellEntry] Insert TOA gagal:', insertErr);
      }
    }
  }

  let pushInfo = { sent: 0, targeted: 0 };
  if (entry.kirim_push && entry.target_roles.length > 0) {
    pushInfo = await sendBellPushNotification({
      rutinKey: execRutinKey,
      label: entry.label,
      jam: entry.jam,
      nadaBel: entry.nada_bel,
      teksPanggilan: entry.teks_panggilan,
      targetAsrama: entry.target_asrama,
      targetRoles: entry.target_roles,
    });
  }

  if (logId) {
    await pool
      .execute(
        `UPDATE panggilan_rutin_log
         SET toa_inserted = ?, push_sent = ?, push_targeted = ?
         WHERE id = ?`,
        [toaInserted, pushInfo.sent, pushInfo.targeted, logId]
      )
      .catch(() => {});
  }

  return {
    skippedDuplicate: false,
    logId,
    toaInserted,
    pushSent: pushInfo.sent,
    pushTargeted: pushInfo.targeted,
  };
}

export async function runBellTick(now: Date = new Date()) {
  const { tanggal, jam, hari } = getWibParts(now);
  const entries = await resolveBellEntriesForDate(now, { onlyEnabled: true });
  const due = entries.filter((e) => e.jam === jam);

  const results = [];
  for (const entry of due) {
    const res = await dispatchBellEntry(entry);
    results.push({
      rutin_key: entry.rutin_key,
      label: entry.label,
      jam: entry.jam,
      ...res,
    });
  }

  return {
    tanggal,
    hari,
    jam,
    checked_total: entries.length,
    due_count: due.length,
    results,
  };
}
