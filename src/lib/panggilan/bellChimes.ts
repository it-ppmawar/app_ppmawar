export type NadaBelId =
  | 'chime_default'
  | 'madrasah_klasik'
  | 'ding_dong'
  | 'peringatan'
  | 'genta_pesantren'
  | 'tanpa_bel';

export type ModeSuaraId = 'bell_and_tts' | 'bell_only' | 'tts_only';

export type BellTargetRole =
  | 'petugas_panggilan'
  | 'guru'
  | 'pengurus_asrama'
  | 'admin'
  | 'staff';

export type BahasaBell = 'id' | 'ar' | 'en' | 'jv';
export type JenisSuaraBell = 'pria' | 'wanita' | 'auto';

export interface TtsSegment {
  bahasa: BahasaBell;
  teks: string;
}

export interface AutoSyncLangTexts {
  teks_sebelum: string;
  teks_mulai: string;
  teks_selesai: string;
}

export const HARI_BELL = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
  'Ahad',
] as const;

export const NADA_BEL_OPTIONS: Array<{
  id: NadaBelId;
  label: string;
  desc: string;
}> = [
  {
    id: 'chime_default',
    label: 'Bel Standar 3 Nada',
    desc: 'Nada lembut D5 – F#5 – A5 khas pengumuman pesantren',
  },
  {
    id: 'madrasah_klasik',
    label: 'Bel Madrasah Klasik',
    desc: 'Dering lonceng listrik sekolah bergetar 2 kali',
  },
  {
    id: 'ding_dong',
    label: 'Ding-Dong Bandara',
    desc: '4 nada hangat C5 – E5 – G5 – C6 untuk transisi jam',
  },
  {
    id: 'peringatan',
    label: 'Nada Peringatan',
    desc: 'Tone tegas 3 kali untuk batas akhir / disiplin waktu',
  },
  {
    id: 'genta_pesantren',
    label: 'Genta / Lonceng Lambat',
    desc: 'Nada rendah bergema untuk pengingat sholat & kegiatan',
  },
  {
    id: 'tanpa_bel',
    label: 'Tanpa Bel',
    desc: 'Langsung membacakan suara pengumuman TTS',
  },
];

export const MODE_SUARA_OPTIONS: Array<{
  id: ModeSuaraId;
  label: string;
  desc: string;
}> = [
  {
    id: 'bell_and_tts',
    label: 'Bel + Pengumuman Suara',
    desc: 'Bunyikan nada lonceng lalu bacakan teks pengumuman',
  },
  {
    id: 'bell_only',
    label: 'Bel Saja (Tanpa TTS)',
    desc: 'Hanya membunyikan nada lonceng tanpa pembacaan teks',
  },
  {
    id: 'tts_only',
    label: 'Pengumuman Suara Saja',
    desc: 'Langsung bacakan teks pengumuman tanpa nada bel',
  },
];

export const BELL_TARGET_ROLE_OPTIONS: Array<{
  id: BellTargetRole;
  label: string;
}> = [
  { id: 'petugas_panggilan', label: 'Petugas TOA' },
  { id: 'guru', label: 'Guru / Ustadz' },
  { id: 'pengurus_asrama', label: 'Pengurus Asrama' },
  { id: 'admin', label: 'Admin' },
  { id: 'staff', label: 'Staff' },
];

export const ALL_BELL_TARGET_ROLES: BellTargetRole[] = [
  'petugas_panggilan',
  'guru',
  'pengurus_asrama',
  'admin',
  'staff',
];

export const BELL_BAHASA_OPTIONS: Array<{
  id: BahasaBell;
  label: string;
  fullLabel: string;
  voiceLang: string;
}> = [
  { id: 'id', label: 'Indonesia', fullLabel: 'Indonesia Baku', voiceLang: 'id-ID' },
  { id: 'ar', label: 'Arab', fullLabel: 'Arab Fasih', voiceLang: 'ar-SA' },
  { id: 'jv', label: 'Jawa', fullLabel: 'Jawa Halus', voiceLang: 'jv-ID' },
  { id: 'en', label: 'Inggris', fullLabel: 'Inggris Native', voiceLang: 'en-US' },
];

export function getBellBahasaInfo(bahasa?: string | null) {
  return BELL_BAHASA_OPTIONS.find((b) => b.id === bahasa) || BELL_BAHASA_OPTIONS[0];
}

export function getBellBahasaLabel(bahasa?: string | null): string {
  return getBellBahasaInfo(bahasa).label;
}

export type BellScheduleTipe = 'madin' | 'quran' | 'kegiatan';
export type BellDefaultKind = 'masuk' | 'selesai' | 'pengingat';

export function getBellTipeLabel(tipe: BellScheduleTipe, bahasa: BahasaBell = 'id'): string {
  if (bahasa === 'ar') {
    if (tipe === 'madin') return 'المدرسة الدينية';
    if (tipe === 'quran') return 'القرآن الكريم';
    return 'نشاط السكن';
  }
  if (bahasa === 'en') {
    if (tipe === 'madin') return 'Islamic School (Madin)';
    if (tipe === 'quran') return "Al-Qur'an";
    return 'Dormitory Activity';
  }
  if (tipe === 'madin') return 'Madrasah Diniyah';
  if (tipe === 'quran') return "Al-Qur'an";
  return 'Kegiatan Asrama';
}

export function getBellTipeShort(tipe: BellScheduleTipe, bahasa: BahasaBell = 'id'): string {
  if (bahasa === 'ar') {
    if (tipe === 'madin') return 'الدينية';
    if (tipe === 'quran') return 'القرآن';
    return 'النشاط';
  }
  if (bahasa === 'en') {
    if (tipe === 'madin') return 'Madin';
    if (tipe === 'quran') return "Qur'an";
    return 'Activity';
  }
  if (tipe === 'madin') return 'Madin';
  if (tipe === 'quran') return "Qur'an";
  return 'Kegiatan';
}

export const BELL_DEFAULT_TEXTS: Record<
  BahasaBell,
  Record<BellScheduleTipe, { teks_sebelum: string; teks_mulai: string; teks_selesai: string }>
> = {
  id: {
    madin: {
      teks_sebelum: 'Perhatian. {menit} menit lagi pelajaran {label_tipe} akan dimulai pukul {jam}. Mohon seluruh santri dan asatidz bersiap menuju kelas.',
      teks_mulai: 'Perhatian. Waktu pelajaran {label_tipe} pukul {jam} telah dimulai. Selamat belajar dan mengajar.',
      teks_selesai: 'Perhatian. Waktu pelajaran {label_tipe} pukul {jam} telah selesai. Terima kasih.',
    },
    quran: {
      teks_sebelum: 'Perhatian. {menit} menit lagi kegiatan {label_tipe} akan dimulai pukul {jam}. Harap seluruh santri segera menuju majelis Al-Quran.',
      teks_mulai: 'Perhatian. Waktu kegiatan {label_tipe} pukul {jam} telah dimulai.',
      teks_selesai: 'Perhatian. Waktu kegiatan {label_tipe} pukul {jam} telah selesai. Terima kasih.',
    },
    kegiatan: {
      teks_sebelum: 'Perhatian. {menit} menit lagi kegiatan asrama pukul {jam} akan dimulai.',
      teks_mulai: 'Perhatian. Waktu kegiatan asrama pukul {jam} telah dimulai.',
      teks_selesai: 'Perhatian. Waktu kegiatan asrama pukul {jam} telah selesai.',
    },
  },
  ar: {
    madin: {
      teks_sebelum: 'انتباه. بعد {menit} دقائق ستبدأ حصة {label_tipe} في الساعة {jam}. يُرجى من جميع الطلاب والأساتذة الاستعداد والتوجه إلى الفصول.',
      teks_mulai: 'انتباه. حان الآن وقت حصة {label_tipe} في الساعة {jam}. نتمنى لكم التوفيق في التعلم والتعليم.',
      teks_selesai: 'انتباه. انتهى الآن وقت حصة {label_tipe} في الساعة {jam}. شكراً لكم.',
    },
    quran: {
      teks_sebelum: 'انتباه. بعد {menit} دقائق سيبدأ نشاط {label_tipe} في الساعة {jam}. يُرجى من جميع الطلاب التوجه إلى مجلس القرآن الكريم.',
      teks_mulai: 'انتباه. حان الآن وقت نشاط {label_tipe} في الساعة {jam}.',
      teks_selesai: 'انتباه. انتهى الآن وقت نشاط {label_tipe} في الساعة {jam}. شكراً لكم.',
    },
    kegiatan: {
      teks_sebelum: 'انتباه. بعد {menit} دقائق سيبدأ {label_tipe} في الساعة {jam}. يُرجى من جميع الطلاب الاستعداد.',
      teks_mulai: 'انتباه. حان الآن وقت {label_tipe} في الساعة {jam}.',
      teks_selesai: 'انتباه. انتهى الآن وقت {label_tipe} في الساعة {jam}. شكراً لكم.',
    },
  },
  jv: {
    madin: {
      teks_sebelum: 'Nyuwun kawigatosan. {menit} menit malih wulangan {label_tipe} badhe kawiwitan tabuh {jam}. Sedaya santri lan asatidz kasuwun siyaga dhateng kelas.',
      teks_mulai: 'Nyuwun kawigatosan. Wekdal wulangan {label_tipe} tabuh {jam} sampun kawiwitan. Sugeng sinau lan mulang.',
      teks_selesai: 'Nyuwun kawigatosan. Wekdal wulangan {label_tipe} tabuh {jam} sampun purna. Matur nuwun.',
    },
    quran: {
      teks_sebelum: 'Nyuwun kawigatosan. {menit} menit malih kagiyatan {label_tipe} badhe kawiwitan tabuh {jam}. Sedaya santri kasuwun enggal tumuju majelis Al-Quran.',
      teks_mulai: 'Nyuwun kawigatosan. Wekdal kagiyatan {label_tipe} tabuh {jam} sampun kawiwitan.',
      teks_selesai: 'Nyuwun kawigatosan. Wekdal kagiyatan {label_tipe} tabuh {jam} sampun purna. Matur nuwun.',
    },
    kegiatan: {
      teks_sebelum: 'Nyuwun kawigatosan. {menit} menit malih kagiyatan asrama tabuh {jam} badhe kawiwitan.',
      teks_mulai: 'Nyuwun kawigatosan. Wekdal kagiyatan asrama tabuh {jam} sampun kawiwitan.',
      teks_selesai: 'Nyuwun kawigatosan. Wekdal kagiyatan asrama tabuh {jam} sampun purna. Matur nuwun.',
    },
  },
  en: {
    madin: {
      teks_sebelum: 'Attention please. {label_tipe} class will begin in {menit} minutes at {jam}. All students and teachers please get ready and head to your classrooms.',
      teks_mulai: 'Attention please. It is now {jam}, time for {label_tipe} class to begin. Have a productive lesson.',
      teks_selesai: 'Attention please. It is now {jam}, {label_tipe} class has ended. Thank you.',
    },
    quran: {
      teks_sebelum: 'Attention please. The {label_tipe} session will begin in {menit} minutes at {jam}. All students please proceed to the Al-Quran hall.',
      teks_mulai: 'Attention please. It is now {jam}, time for the {label_tipe} session to begin.',
      teks_selesai: 'Attention please. It is now {jam}, the {label_tipe} session has ended. Thank you.',
    },
    kegiatan: {
      teks_sebelum: 'Attention please. {label_tipe} will begin in {menit} minutes at {jam}. Please get ready.',
      teks_mulai: 'Attention please. It is now {jam}, time for {label_tipe} to begin.',
      teks_selesai: 'Attention please. It is now {jam}, {label_tipe} has ended. Thank you.',
    },
  },
};

export const BELL_ROUTINE_DEFAULT_TEXTS: Record<BahasaBell, Record<BellDefaultKind, string>> = {
  id: {
    masuk: 'Perhatian. Waktu pelajaran dimulai. Mohon seluruh santri menuju kelas masing-masing.',
    selesai: 'Perhatian. Waktu pelajaran telah selesai. Terima kasih.',
    pengingat: 'Perhatian. Lima menit lagi waktu kegiatan akan dimulai. Mohon seluruh santri bersiap.',
  },
  ar: {
    masuk: 'انتباه. حان الآن وقت الحصة الدراسية. يُرجى من جميع الطلاب التوجه إلى فصولهم.',
    selesai: 'انتباه. انتهى الآن وقت الحصة الدراسية. شكراً لكم.',
    pengingat: 'انتباه. بعد خمس دقائق سيبدأ النشاط. يُرجى من جميع الطلاب الاستعداد.',
  },
  jv: {
    masuk: 'Nyuwun kawigatosan. Wekdal wulangan sampun kawiwitan. Sedaya santri kasuwun tumuju kelas piyambak-piyambak.',
    selesai: 'Nyuwun kawigatosan. Wekdal wulangan sampun purna. Matur nuwun.',
    pengingat: 'Nyuwun kawigatosan. Gangsal menit malih kagiyatan badhe kawiwitan. Sedaya santri kasuwun siyaga.',
  },
  en: {
    masuk: 'Attention please. Class is now starting. All students please head to your classrooms.',
    selesai: 'Attention please. Class has ended. Thank you.',
    pengingat: 'Attention please. The activity will start in five minutes. All students please get ready.',
  },
};

export function getBellDefaultTexts(tipe: BellScheduleTipe, bahasa: BahasaBell = 'id') {
  const dict = BELL_DEFAULT_TEXTS[bahasa] || BELL_DEFAULT_TEXTS.id;
  return { ...dict[tipe] };
}

export function getBellRoutineDefaultText(
  bahasa: BahasaBell = 'id',
  kind: BellDefaultKind = 'masuk'
): string {
  const dict = BELL_ROUTINE_DEFAULT_TEXTS[bahasa] || BELL_ROUTINE_DEFAULT_TEXTS.id;
  return dict[kind];
}

export function isAnyDefaultRoutineText(text: string): boolean {
  const normalized = String(text || '').trim();
  if (!normalized) return true;
  return Object.values(BELL_ROUTINE_DEFAULT_TEXTS).some((group) =>
    Object.values(group).some((t) => t.trim() === normalized)
  );
}

export function renderBellTemplate(
  template: string,
  vars: {
    tipe: BellScheduleTipe;
    jam: string;
    menit: number;
    kelasList: string[];
    jumlahKelas: number;
  },
  bahasa: BahasaBell = 'id'
): string {
  const trimmed = String(template || '').trim();
  if (!trimmed) return '';
  const allFallback =
    bahasa === 'ar' ? 'جميع الفصول' : bahasa === 'en' ? 'all classes' : bahasa === 'jv' ? 'sedaya kelas' : 'semua kelas';
  const moreSuffix =
    bahasa === 'ar' ? ' وغيرها' : bahasa === 'en' ? ' and others' : bahasa === 'jv' ? ' lan sanesipun' : ' dan lainnya';
  const sampleKelas =
    vars.kelasList.length <= 3
      ? vars.kelasList.join(', ')
      : `${vars.kelasList.slice(0, 3).join(', ')}${moreSuffix}`;
  return trimmed
    .replace(/\{tipe\}/g, getBellTipeShort(vars.tipe, bahasa))
    .replace(/\{label_tipe\}/g, getBellTipeLabel(vars.tipe, bahasa))
    .replace(/\{jam\}/g, vars.jam)
    .replace(/\{menit\}/g, String(vars.menit))
    .replace(/\{kelas_list\}/g, sampleKelas || allFallback)
    .replace(/\{jumlah_kelas\}/g, String(vars.jumlahKelas))
    .trim();
}

export const BELL_AUTO_SYNC_SETTING_KEY = 'bell_auto_sync_config';
export const BELL_SCHEDULE_VERSION_KEY = 'bell_schedule_version';

export interface BellRoutineRecord {
  id: number;
  label: string;
  jam: string;
  hari: string[];
  aktif: boolean;
  sumber: 'custom' | 'impor';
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
  urutan: number;
}

export interface AutoSyncTypeConfig {
  aktif: boolean;
  mulai: boolean;
  sebelum_menit: number;
  selesai: boolean;
  nada_bel_sebelum: NadaBelId;
  nada_bel_mulai: NadaBelId;
  nada_bel_selesai: NadaBelId;
  mode_suara: ModeSuaraId;
  teks_sebelum: string;
  teks_mulai: string;
  teks_selesai: string;
  teks_per_bahasa?: Partial<Record<BahasaBell, AutoSyncLangTexts>>;
}

export interface BellAutoSyncConfig {
  aktif: boolean;
  ikuti_mode_libur: boolean;
  lewati_jika_ada_kustom: boolean;
  madin: AutoSyncTypeConfig;
  quran: AutoSyncTypeConfig;
  kegiatan: AutoSyncTypeConfig;
  bahasa: BahasaBell;
  bahasa_list?: BahasaBell[];
  jenis_suara: JenisSuaraBell;
  pengulangan: number;
  volume: number;
  rate: number;
  target_asrama: string[];
  kirim_toa: boolean;
  kirim_push: boolean;
  target_roles: BellTargetRole[];
}

export const DEFAULT_BELL_AUTO_SYNC_CONFIG: BellAutoSyncConfig = {
  aktif: false,
  ikuti_mode_libur: true,
  lewati_jika_ada_kustom: true,
  madin: {
    aktif: true,
    mulai: true,
    sebelum_menit: 5,
    selesai: true,
    nada_bel_sebelum: 'peringatan',
    nada_bel_mulai: 'madrasah_klasik',
    nada_bel_selesai: 'ding_dong',
    mode_suara: 'bell_and_tts',
    ...BELL_DEFAULT_TEXTS.id.madin,
  },
  quran: {
    aktif: true,
    mulai: true,
    sebelum_menit: 5,
    selesai: true,
    nada_bel_sebelum: 'genta_pesantren',
    nada_bel_mulai: 'chime_default',
    nada_bel_selesai: 'ding_dong',
    mode_suara: 'bell_and_tts',
    ...BELL_DEFAULT_TEXTS.id.quran,
  },
  kegiatan: {
    aktif: false,
    mulai: true,
    sebelum_menit: 0,
    selesai: false,
    nada_bel_sebelum: 'chime_default',
    nada_bel_mulai: 'genta_pesantren',
    nada_bel_selesai: 'ding_dong',
    mode_suara: 'bell_and_tts',
    ...BELL_DEFAULT_TEXTS.id.kegiatan,
  },
  bahasa: 'id',
  bahasa_list: ['id'],
  jenis_suara: 'pria',
  pengulangan: 1,
  volume: 1.0,
  rate: 0.88,
  target_asrama: [],
  kirim_toa: true,
  kirim_push: true,
  target_roles: [...ALL_BELL_TARGET_ROLES],
};

const VALID_NADA_SET = new Set<string>(NADA_BEL_OPTIONS.map((o) => o.id));
const VALID_MODE_SET = new Set<string>(MODE_SUARA_OPTIONS.map((o) => o.id));
const VALID_ROLE_SET = new Set<string>(ALL_BELL_TARGET_ROLES);
const VALID_DAY_SET = new Set<string>(HARI_BELL);
const VALID_BAHASA_SET = new Set<string>(['id', 'ar', 'en', 'jv']);
const VALID_SUARA_SET = new Set<string>(['pria', 'wanita', 'auto']);

export function getNadaBelLabel(id?: string | null): string {
  const found = NADA_BEL_OPTIONS.find((o) => o.id === id);
  return found ? found.label : 'Bel Standar 3 Nada';
}

export function sanitizeNadaBel(raw?: unknown): NadaBelId {
  const s = String(raw || '').trim();
  return VALID_NADA_SET.has(s) ? (s as NadaBelId) : 'chime_default';
}

export function sanitizeModeSuara(raw?: unknown): ModeSuaraId {
  const s = String(raw || '').trim();
  return VALID_MODE_SET.has(s) ? (s as ModeSuaraId) : 'bell_and_tts';
}

export function sanitizeTargetRoles(raw: unknown): BellTargetRole[] {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = [];
    }
  }
  const clean = Array.from(
    new Set(
      arr
        .map((v) => String(v || '').trim())
        .filter((v) => VALID_ROLE_SET.has(v))
    )
  ) as BellTargetRole[];
  return clean;
}

export function sanitizeHariList(raw: unknown): string[] {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = [];
    }
  }
  return Array.from(
    new Set(
      arr
        .map((v) => String(v || '').trim())
        .map((v) => (v === 'Minggu' ? 'Ahad' : v))
        .filter((v) => VALID_DAY_SET.has(v))
    )
  );
}

export function sanitizeStringList(raw: unknown): string[] {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = [];
    }
  }
  return Array.from(
    new Set(
      arr
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    )
  );
}

export function isValidHHmm(val?: string | null): val is string {
  return Boolean(val && /^([01]\d|2[0-3]):[0-5]\d$/.test(val.trim()));
}

export function sanitizeBahasa(raw?: unknown): BahasaBell {
  const s = String(raw || '').trim();
  return VALID_BAHASA_SET.has(s) ? (s as BahasaBell) : 'id';
}

export function sanitizeBahasaList(raw: unknown, fallback: BahasaBell = 'id'): BahasaBell[] {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
      else arr = raw.split(/[,;\s]+/);
    } catch {
      arr = raw.split(/[,;\s]+/);
    }
  }
  const clean: BahasaBell[] = [];
  for (const item of arr) {
    const s = String(item || '').trim();
    if (VALID_BAHASA_SET.has(s) && !clean.includes(s as BahasaBell)) {
      clean.push(s as BahasaBell);
    }
  }
  return clean.length > 0 ? clean : [fallback];
}

export function toggleBahasaInOrder(list: BahasaBell[], lang: BahasaBell): BahasaBell[] {
  if (list.includes(lang)) {
    if (list.length <= 1) return list; // Minimal 1 bahasa tetap aktif
    return list.filter((l) => l !== lang);
  }
  return [...list, lang];
}

export function formatBahasaOrderText(list: BahasaBell[]): string {
  const active = list.length > 0 ? list : (['id'] as BahasaBell[]);
  return active.map((l, idx) => `${idx + 1}. ${getBellBahasaLabel(l)}`).join(' → ');
}

export function sanitizeTtsSegments(raw: unknown): TtsSegment[] {
  let arr: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      arr = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  const out: TtsSegment[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as any;
    const teks = String(obj.teks || '').trim();
    if (!teks) continue;
    out.push({
      bahasa: sanitizeBahasa(obj.bahasa),
      teks,
    });
  }
  return out.slice(0, 4);
}

export function parseTtsSegments(raw: unknown): TtsSegment[] {
  return sanitizeTtsSegments(raw);
}

export function buildCombinedTtsText(segments: TtsSegment[], fallback = ''): string {
  const clean = segments.filter((s) => s.teks.trim().length > 0);
  if (clean.length === 0) return String(fallback || '').trim();
  if (clean.length === 1) return clean[0].teks.trim();
  return clean.map((s) => s.teks.trim()).join('\n');
}

export function getAutoSyncTextsForLang(
  cfg: AutoSyncTypeConfig,
  tipe: BellScheduleTipe,
  lang: BahasaBell,
  primaryBahasa: BahasaBell
): AutoSyncLangTexts {
  const stored = cfg.teks_per_bahasa?.[lang];
  if (stored) {
    const def = getBellDefaultTexts(tipe, lang);
    return {
      teks_sebelum: typeof stored.teks_sebelum === 'string' ? stored.teks_sebelum : def.teks_sebelum,
      teks_mulai: typeof stored.teks_mulai === 'string' ? stored.teks_mulai : def.teks_mulai,
      teks_selesai: typeof stored.teks_selesai === 'string' ? stored.teks_selesai : def.teks_selesai,
    };
  }
  if (lang === primaryBahasa) {
    return {
      teks_sebelum: cfg.teks_sebelum,
      teks_mulai: cfg.teks_mulai,
      teks_selesai: cfg.teks_selesai,
    };
  }
  return getBellDefaultTexts(tipe, lang);
}

export function sanitizeJenisSuara(raw?: unknown): JenisSuaraBell {
  const s = String(raw || '').trim();
  return VALID_SUARA_SET.has(s) ? (s as JenisSuaraBell) : 'pria';
}

export function clampVolume(val: unknown, fallback = 1.0): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(Math.max(num, 0), 1) * 100) / 100;
}

export function clampRate(val: unknown, fallback = 0.88): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(Math.max(num, 0.5), 1.5) * 100) / 100;
}

export function clampPengulangan(val: unknown, fallback = 1): number {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(num, 1), 5);
}

function sanitizeTypeConfig(raw: any, def: AutoSyncTypeConfig): AutoSyncTypeConfig {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const sebelumNum = Math.round(Number(obj.sebelum_menit ?? def.sebelum_menit));
  let teksPerBahasa: Partial<Record<BahasaBell, AutoSyncLangTexts>> | undefined;
  if (obj.teks_per_bahasa && typeof obj.teks_per_bahasa === 'object') {
    const map: Partial<Record<BahasaBell, AutoSyncLangTexts>> = {};
    (['id', 'ar', 'jv', 'en'] as BahasaBell[]).forEach((lang) => {
      const entry = obj.teks_per_bahasa[lang];
      if (entry && typeof entry === 'object') {
        map[lang] = {
          teks_sebelum: typeof entry.teks_sebelum === 'string' ? entry.teks_sebelum : '',
          teks_mulai: typeof entry.teks_mulai === 'string' ? entry.teks_mulai : '',
          teks_selesai: typeof entry.teks_selesai === 'string' ? entry.teks_selesai : '',
        };
      }
    });
    if (Object.keys(map).length > 0) teksPerBahasa = map;
  }
  return {
    aktif: obj.aktif !== undefined ? Boolean(obj.aktif) : def.aktif,
    mulai: obj.mulai !== undefined ? Boolean(obj.mulai) : def.mulai,
    sebelum_menit: Number.isFinite(sebelumNum) ? Math.min(Math.max(sebelumNum, 0), 60) : def.sebelum_menit,
    selesai: obj.selesai !== undefined ? Boolean(obj.selesai) : def.selesai,
    nada_bel_sebelum: sanitizeNadaBel(obj.nada_bel_sebelum ?? def.nada_bel_sebelum),
    nada_bel_mulai: sanitizeNadaBel(obj.nada_bel_mulai ?? def.nada_bel_mulai),
    nada_bel_selesai: sanitizeNadaBel(obj.nada_bel_selesai ?? def.nada_bel_selesai),
    mode_suara: sanitizeModeSuara(obj.mode_suara ?? def.mode_suara),
    teks_sebelum: typeof obj.teks_sebelum === 'string' ? obj.teks_sebelum : def.teks_sebelum,
    teks_mulai: typeof obj.teks_mulai === 'string' ? obj.teks_mulai : def.teks_mulai,
    teks_selesai: typeof obj.teks_selesai === 'string' ? obj.teks_selesai : def.teks_selesai,
    ...(teksPerBahasa ? { teks_per_bahasa: teksPerBahasa } : {}),
  };
}

export function sanitizeBellAutoSyncConfig(raw: unknown): BellAutoSyncConfig {
  let parsed: any = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return cloneDefaultAutoSync();
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return cloneDefaultAutoSync();
    }
  }
  if (!parsed || typeof parsed !== 'object') return cloneDefaultAutoSync();

  const roles = parsed.target_roles !== undefined
    ? sanitizeTargetRoles(parsed.target_roles)
    : [...DEFAULT_BELL_AUTO_SYNC_CONFIG.target_roles];

  const primaryBahasa = sanitizeBahasa(parsed.bahasa);
  const bahasaList = sanitizeBahasaList(parsed.bahasa_list, primaryBahasa);

  return {
    aktif: Boolean(parsed.aktif),
    ikuti_mode_libur: parsed.ikuti_mode_libur !== undefined ? Boolean(parsed.ikuti_mode_libur) : true,
    lewati_jika_ada_kustom: parsed.lewati_jika_ada_kustom !== undefined ? Boolean(parsed.lewati_jika_ada_kustom) : true,
    madin: sanitizeTypeConfig(parsed.madin, DEFAULT_BELL_AUTO_SYNC_CONFIG.madin),
    quran: sanitizeTypeConfig(parsed.quran, DEFAULT_BELL_AUTO_SYNC_CONFIG.quran),
    kegiatan: sanitizeTypeConfig(parsed.kegiatan, DEFAULT_BELL_AUTO_SYNC_CONFIG.kegiatan),
    bahasa: bahasaList[0] || primaryBahasa,
    bahasa_list: bahasaList,
    jenis_suara: sanitizeJenisSuara(parsed.jenis_suara),
    pengulangan: clampPengulangan(parsed.pengulangan, 1),
    volume: clampVolume(parsed.volume, 1.0),
    rate: clampRate(parsed.rate, 0.88),
    target_asrama: sanitizeStringList(parsed.target_asrama),
    kirim_toa: parsed.kirim_toa !== undefined ? Boolean(parsed.kirim_toa) : true,
    kirim_push: parsed.kirim_push !== undefined ? Boolean(parsed.kirim_push) : true,
    target_roles: roles,
  };
}

function cloneDefaultAutoSync(): BellAutoSyncConfig {
  return {
    ...DEFAULT_BELL_AUTO_SYNC_CONFIG,
    madin: { ...DEFAULT_BELL_AUTO_SYNC_CONFIG.madin },
    quran: { ...DEFAULT_BELL_AUTO_SYNC_CONFIG.quran },
    kegiatan: { ...DEFAULT_BELL_AUTO_SYNC_CONFIG.kegiatan },
    target_asrama: [...DEFAULT_BELL_AUTO_SYNC_CONFIG.target_asrama],
    target_roles: [...DEFAULT_BELL_AUTO_SYNC_CONFIG.target_roles],
  };
}

export function normalizeAsramaName(val?: string | null): string {
  if (!val) return '';
  return String(val)
    .toLowerCase()
    .replace(/^asrama\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getWibParts(date: Date = new Date()): {
  tanggal: string; // YYYY-MM-DD
  jam: string;     // HH:mm
  hari: string;    // Senin..Ahad
  menit: number;   // 0..1439
} {
  const tanggal = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(date);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const map: Record<string, string> = {};
  parts.forEach((p) => { map[p.type] = p.value; });

  const dayMap: Record<string, string> = {
    Mon: 'Senin',
    Tue: 'Selasa',
    Wed: 'Rabu',
    Thu: 'Kamis',
    Fri: 'Jumat',
    Sat: 'Sabtu',
    Sun: 'Ahad',
  };
  const h = Number(map.hour || 0) % 24;
  const m = Number(map.minute || 0) % 60;
  return {
    tanggal,
    jam: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    hari: dayMap[map.weekday] || 'Senin',
    menit: h * 60 + m,
  };
}

export function minutesToHHmm(totalMinutes: number): string {
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return ((h || 0) * 60) + (m || 0);
}

/**
 * Web Audio synthesizer untuk semua pilihan nada lonceng (identik dengan ChimePlayer.kt di APK TOA).
 */
export async function playBellChimeWeb(
  nadaBel: NadaBelId = 'chime_default',
  volume: number = 1.0,
  existingCtx?: AudioContext | null
): Promise<void> {
  if (typeof window === 'undefined' || volume <= 0 || nadaBel === 'tanpa_bel') return;

  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return;

  const ownsCtx = !existingCtx;
  const ctx: AudioContext = existingCtx || new AudioCtx();
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') return;

    const now = ctx.currentTime + 0.04;
    let totalWaitMs = 950;

    const scheduleTone = (
      freq: number,
      offsetSec: number,
      durSec: number,
      gainPeak: number,
      type: OscillatorType = 'sine',
      decay = 5.0
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = now + offsetSec;
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainPeak), t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(0.05, durSec));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + durSec + 0.02);
      void decay;
    };

    if (nadaBel === 'madrasah_klasik') {
      // Lonceng listrik sekolah bergetar 2 burst (harmonisasi metalik)
      const g = Math.min(Math.max(volume * 0.22, 0.04), 0.32);
      for (const burstOffset of [0, 0.72]) {
        for (let i = 0; i < 10; i++) {
          const t = burstOffset + i * 0.052;
          scheduleTone(1396.91, t, 0.09, g, 'triangle');
          scheduleTone(2793.83, t, 0.07, g * 0.45, 'sine');
          scheduleTone(2110.0, t, 0.06, g * 0.35, 'sine');
        }
      }
      totalWaitMs = 1550;
    } else if (nadaBel === 'ding_dong') {
      // 4 nada hangat C5 - E5 - G5 - C6 (ala pengumuman bandara)
      const notes = [523.25, 659.25, 783.99, 1046.5];
      const g = Math.min(Math.max(volume * 0.32, 0.05), 0.42);
      notes.forEach((f, idx) => {
        const t = idx * 0.34;
        scheduleTone(f, t, idx === notes.length - 1 ? 0.95 : 0.62, g, 'sine');
        scheduleTone(f * 2, t, idx === notes.length - 1 ? 0.55 : 0.32, g * 0.22, 'sine');
      });
      totalWaitMs = 2100;
    } else if (nadaBel === 'peringatan') {
      // 3 beep tegas G5
      const g = Math.min(Math.max(volume * 0.28, 0.05), 0.38);
      for (let i = 0; i < 3; i++) {
        const t = i * 0.26;
        scheduleTone(880.0, t, 0.16, g, 'square');
        scheduleTone(1320.0, t, 0.14, g * 0.25, 'sine');
      }
      totalWaitMs = 950;
    } else if (nadaBel === 'genta_pesantren') {
      // Genta/lonceng dalam bergema 2 pukulan (C4 -> G4 overtone)
      const g = Math.min(Math.max(volume * 0.36, 0.06), 0.45);
      for (const offset of [0, 0.95]) {
        scheduleTone(261.63, offset, 1.35, g, 'sine');
        scheduleTone(523.25, offset, 1.05, g * 0.42, 'sine');
        scheduleTone(783.99, offset, 0.72, g * 0.24, 'triangle');
      }
      totalWaitMs = 2400;
    } else {
      // chime_default: D5 - F#5 - A5
      const notes = [587.33, 739.99, 880.0];
      const g = Math.min(Math.max(volume * 0.35, 0.05), 0.45);
      notes.forEach((f, idx) => {
        scheduleTone(f, idx * 0.22, 0.50, g, 'sine');
      });
      totalWaitMs = 1050;
    }

    await new Promise((r) => setTimeout(r, totalWaitMs));
  } catch {
    // Abaikan error audio agar panggilan tidak macet
  } finally {
    if (ownsCtx) {
      setTimeout(() => {
        ctx.close().catch(() => {});
      }, 250);
    }
  }
}

let activePreviewCtx: AudioContext | null = null;
let activePreviewSource: AudioBufferSourceNode | null = null;

export function stopBellTtsPreviewWeb(): void {
  if (typeof window === 'undefined') return;
  try {
    if (activePreviewSource) {
      activePreviewSource.onended = null;
      activePreviewSource.stop();
      activePreviewSource = null;
    }
  } catch { /* ignore */ }
  try {
    if (activePreviewCtx) {
      activePreviewCtx.close().catch(() => {});
      activePreviewCtx = null;
    }
  } catch { /* ignore */ }
  try {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch { /* ignore */ }
}

/**
 * Preview audio bell (opsional nada lonceng + TTS via `/api/tts` dan fallback `speechSynthesis`),
 * meniru alur preview di halaman Format Panggilan & Panggilan Santri.
 */
/**
 * Menghubungkan AudioBufferSourceNode ke output dengan tuning suara adaptif:
 * - Jika `isNativeVoice === true` (Google Cloud / Azure Neural pria/wanita asli):
 *   matikan detune & filter supaya suara studio tetap 100% natural.
 * - Jika `isNativeVoice === false` (fallback Google Translate TTS gratis):
 *   wanita dibiarkan netral (detune 0), pria memakai penurunan nada halus (-115 cents)
 *   + warm bass EQ (lowshelf 180Hz +5.5dB, peaking 2800Hz -2.2dB) agar lebih alami.
 */
export function connectTtsVoiceNode(
  ctx: AudioContext,
  source: AudioBufferSourceNode,
  destination: AudioNode,
  volume: number,
  jenisSuara: string = 'pria',
  isNativeVoice: boolean = false
): GainNode {
  const gain = ctx.createGain();
  gain.gain.value = Math.min(Math.max(Number(volume ?? 1), 0), 1);

  if (isNativeVoice || jenisSuara === 'wanita') {
    source.detune.value = 0;
    source.connect(gain);
    gain.connect(destination);
    return gain;
  }

  source.detune.value = -115;
  if (typeof ctx.createBiquadFilter === 'function') {
    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 180;
    lowShelf.gain.value = 5.5;

    const presenceCut = ctx.createBiquadFilter();
    presenceCut.type = 'peaking';
    presenceCut.frequency.value = 2800;
    presenceCut.Q.value = 1.0;
    presenceCut.gain.value = -2.2;

    source.connect(lowShelf);
    lowShelf.connect(presenceCut);
    presenceCut.connect(gain);
    gain.connect(destination);
  } else {
    source.connect(gain);
    gain.connect(destination);
  }
  return gain;
}

export interface TtsPreviewMeta {
  provider: string;
  nativeVoice: boolean;
  cache: string;
}

export async function playBellTtsPreviewWeb(params: {
  text: string;
  bahasa?: BahasaBell;
  jenisSuara?: JenisSuaraBell;
  nadaBel?: NadaBelId;
  modeSuara?: ModeSuaraId;
  volume?: number;
  rate?: number;
  prefetchedBuffer?: ArrayBuffer | null;
  prefetchedNativeVoice?: boolean;
  prefetchedMeta?: TtsPreviewMeta | null;
  onTtsMeta?: (meta: TtsPreviewMeta) => void;
}): Promise<void> {
  if (typeof window === 'undefined') return;
  stopBellTtsPreviewWeb();

  const bahasa: BahasaBell = params.bahasa || 'id';
  const jenisSuara: JenisSuaraBell = params.jenisSuara || 'pria';
  const voiceParam = jenisSuara === 'wanita' ? 'wanita' : 'pria';
  const modeSuara: ModeSuaraId = params.modeSuara || 'bell_and_tts';
  const nadaBel: NadaBelId = params.nadaBel || 'chime_default';
  const volume = Math.min(Math.max(Number(params.volume ?? 0.9), 0.05), 1);
  const rate = Math.min(Math.max(Number(params.rate ?? 0.9), 0.5), 1.5);
  const textToPlay = String(params.text || '').trim();

  if (modeSuara !== 'tts_only' && nadaBel !== 'tanpa_bel') {
    await playBellChimeWeb(nadaBel, volume);
  }
  if (modeSuara === 'bell_only' || !textToPlay) return;

  const isArabicScript = /[\u0600-\u06FF]/.test(textToPlay);
  const targetLang = isArabicScript ? 'ar' : (bahasa === 'ar' || bahasa === 'en' || bahasa === 'jv') ? bahasa : 'id';

  try {
    let arrayBuffer: ArrayBuffer;
    let isNativeVoice = Boolean(params.prefetchedNativeVoice);
    if (params.prefetchedBuffer) {
      arrayBuffer = params.prefetchedBuffer.slice(0);
      if (params.prefetchedMeta) {
        params.onTtsMeta?.(params.prefetchedMeta);
      }
    } else {
      const ttsUrl = `/api/tts?text=${encodeURIComponent(textToPlay)}&lang=${encodeURIComponent(targetLang)}&voice=${encodeURIComponent(voiceParam)}&_t=${Date.now()}`;
      const res = await fetch(ttsUrl, { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 400) {
          const errJson = await res.json().catch(() => null);
          if (errJson?.filtered) {
            throw Object.assign(new Error(errJson.error || 'Teks ditolak oleh filter ucapan.'), {
              isFiltered: true,
            });
          }
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const provider = res.headers.get('X-TTS-Provider') || 'tidak diketahui';
      isNativeVoice = res.headers.get('X-TTS-Voice-Native') === '1';
      const cache = res.headers.get('X-TTS-Cache') || '-';
      params.onTtsMeta?.({ provider, nativeVoice: isNativeVoice, cache });
      arrayBuffer = await res.arrayBuffer();
    }

    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) throw new Error('No AudioContext');
    const ctx = new AudioCtx();
    activePreviewCtx = ctx;
    if (ctx.state === 'suspended') await ctx.resume();

    const audioBuffer = await ctx.decodeAudioData(arrayBuffer).catch((decodeErr) => {
      if (activePreviewCtx === ctx) {
        activePreviewCtx = null;
      }
      ctx.close().catch(() => {});
      throw decodeErr;
    });
    if (activePreviewCtx !== ctx) {
      ctx.close().catch(() => {});
      return; // Dibatalkan oleh klik preview baru
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.value = isNativeVoice ? Math.min(Math.max(rate, 0.7), 1.3) : rate;
    connectTtsVoiceNode(ctx, source, ctx.destination, volume, voiceParam, isNativeVoice);
    activePreviewSource = source;

    await new Promise<void>((resolve) => {
      source.onended = () => {
        if (activePreviewSource === source) activePreviewSource = null;
        if (activePreviewCtx === ctx) {
          activePreviewCtx = null;
          ctx.close().catch(() => {});
        }
        resolve();
      };
      source.start(0);
    });
  } catch (err: any) {
    if (err?.isFiltered) {
      throw err;
    }
    console.warn('[playBellTtsPreviewWeb] Proxy gagal, fallback ke WebSpeech:', err);
    params.onTtsMeta?.({ provider: 'webspeech', nativeVoice: false, cache: '-' });
    if ('speechSynthesis' in window) {
      await new Promise<void>((resolve) => {
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume();
        const utter = new SpeechSynthesisUtterance(textToPlay);
        utter.rate = Math.min(Math.max(rate, 0.7), 1.2);
        utter.volume = volume;
        utter.lang = getBellBahasaInfo(targetLang).voiceLang;
        utter.pitch = jenisSuara === 'wanita' ? 1.15 : jenisSuara === 'pria' ? 0.85 : 1.0;

        const voices = window.speechSynthesis.getVoices();
        const maleKw = ['andika', 'male', 'man', 'laki', 'idm', 'wavenet-b', 'wavenet-d', 'standard-b', 'standard-d'];
        const femaleKw = ['female', 'woman', 'perempuan', 'wanita', 'wavenet-a', 'wavenet-c', 'wavenet-e', 'wavenet-f', 'standard-a', 'standard-c', 'standard-e', 'standard-f', 'zira', 'yuna', 'kyoko'];
        const candidates = voices.filter((v) => v.lang.toLowerCase().startsWith(targetLang));
        if (candidates.length > 0) {
          if (jenisSuara === 'wanita') {
            const femaleVoice = candidates.find((v) => femaleKw.some((kw) => v.name.toLowerCase().includes(kw)));
            if (femaleVoice) utter.voice = femaleVoice;
          } else if (jenisSuara === 'pria') {
            const maleVoice = candidates.find((v) => maleKw.some((kw) => v.name.toLowerCase().includes(kw)));
            if (maleVoice) utter.voice = maleVoice;
          }
        }

        utter.onend = () => resolve();
        utter.onerror = () => resolve();
        window.speechSynthesis.speak(utter);
      });
    }
  }
}

let activeSequenceToken = 0;

export function cancelBellTtsSequencePreviewWeb(): void {
  activeSequenceToken++;
  stopBellTtsPreviewWeb();
}

/**
 * Memutar 1 nada lonceng di awal lalu membacakan beberapa segmen bahasa secara berurutan
 * dengan logat masing-masing bahasa.
 */
async function prefetchPreviewBuffer(
  text: string,
  bahasa: BahasaBell,
  jenisSuara: JenisSuaraBell = 'pria'
): Promise<{
  buffer: ArrayBuffer | null;
  nativeVoice: boolean;
  meta: TtsPreviewMeta | null;
  filteredError: Error | null;
}> {
  const isArabicScript = /[\u0600-\u06FF]/.test(text);
  const targetLang = isArabicScript ? 'ar' : (bahasa === 'ar' || bahasa === 'en' || bahasa === 'jv') ? bahasa : 'id';
  const voiceParam = jenisSuara === 'wanita' ? 'wanita' : 'pria';
  try {
    const ttsUrl = `/api/tts?text=${encodeURIComponent(text)}&lang=${encodeURIComponent(targetLang)}&voice=${encodeURIComponent(voiceParam)}&_t=${Date.now()}`;
    const res = await fetch(ttsUrl, { cache: 'no-store' });
    if (!res.ok) {
      if (res.status === 400) {
        const errJson = await res.json().catch(() => null);
        if (errJson?.filtered) {
          return {
            buffer: null,
            nativeVoice: false,
            meta: null,
            filteredError: Object.assign(new Error(errJson.error || 'Teks ditolak oleh filter ucapan.'), {
              isFiltered: true,
            }),
          };
        }
      }
      return { buffer: null, nativeVoice: false, meta: null, filteredError: null };
    }
    const provider = res.headers.get('X-TTS-Provider') || 'tidak diketahui';
    const nativeVoice = res.headers.get('X-TTS-Voice-Native') === '1';
    const cache = res.headers.get('X-TTS-Cache') || '-';
    return {
      buffer: await res.arrayBuffer(),
      nativeVoice,
      meta: { provider, nativeVoice, cache },
      filteredError: null,
    };
  } catch {
    return { buffer: null, nativeVoice: false, meta: null, filteredError: null };
  }
}

export async function playBellTtsSequencePreviewWeb(params: {
  segments: TtsSegment[];
  jenisSuara?: JenisSuaraBell;
  nadaBel?: NadaBelId;
  modeSuara?: ModeSuaraId;
  volume?: number;
  rate?: number;
  onTtsMeta?: (meta: TtsPreviewMeta) => void;
}): Promise<void> {
  if (typeof window === 'undefined') return;
  const token = ++activeSequenceToken;
  stopBellTtsPreviewWeb();

  const segments = (params.segments || []).filter((s) => s.teks.trim().length > 0);
  const modeSuara: ModeSuaraId = params.modeSuara || 'bell_and_tts';
  const nadaBel: NadaBelId = params.nadaBel || 'chime_default';
  const volume = Math.min(Math.max(Number(params.volume ?? 0.9), 0.05), 1);

  // Prefetch berurutan (bukan Promise.all) agar multi-bahasa tidak memicu batas RPM gratis Gemini (HTTP 429)
  const prefetchSequentially = async () => {
    const results: Array<{
      buffer: ArrayBuffer | null;
      nativeVoice: boolean;
      meta: TtsPreviewMeta | null;
      filteredError: Error | null;
    }> = [];
    for (const seg of segments) {
      if (token !== activeSequenceToken) break;
      const item = await prefetchPreviewBuffer(seg.teks, seg.bahasa, params.jenisSuara);
      results.push(item);
      if (item.filteredError) break;
    }
    return results;
  };

  const prefetchPromise =
    modeSuara !== 'bell_only' && segments.length > 0 ? prefetchSequentially() : null;

  if (modeSuara !== 'tts_only' && nadaBel !== 'tanpa_bel') {
    await playBellChimeWeb(nadaBel, volume);
  }
  if (token !== activeSequenceToken || modeSuara === 'bell_only' || segments.length === 0) return;

  const prefetched = prefetchPromise ? await prefetchPromise : [];
  if (token !== activeSequenceToken) return;
  const filteredHit = prefetched.find((p) => p.filteredError);
  if (filteredHit?.filteredError) {
    throw filteredHit.filteredError;
  }

  for (let i = 0; i < segments.length; i++) {
    if (token !== activeSequenceToken) return;
    await playBellTtsPreviewWeb({
      text: segments[i].teks,
      bahasa: segments[i].bahasa,
      jenisSuara: params.jenisSuara,
      nadaBel: 'tanpa_bel',
      modeSuara: 'tts_only',
      volume,
      rate: params.rate,
      prefetchedBuffer: prefetched[i]?.buffer ?? null,
      prefetchedNativeVoice: prefetched[i]?.nativeVoice ?? false,
      prefetchedMeta: prefetched[i]?.meta ?? null,
      onTtsMeta: params.onTtsMeta,
    });
    if (token !== activeSequenceToken) return;
    if (i < segments.length - 1) {
      await new Promise((r) => setTimeout(r, 60));
    }
  }
}
