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
}

export interface BellAutoSyncConfig {
  aktif: boolean;
  ikuti_mode_libur: boolean;
  lewati_jika_ada_kustom: boolean;
  madin: AutoSyncTypeConfig;
  quran: AutoSyncTypeConfig;
  kegiatan: AutoSyncTypeConfig;
  bahasa: BahasaBell;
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
    teks_sebelum: 'Perhatian. {menit} menit lagi pelajaran {label_tipe} akan dimulai pukul {jam}. Mohon seluruh santri dan asatidz bersiap menuju kelas.',
    teks_mulai: 'Perhatian. Waktu pelajaran {label_tipe} pukul {jam} telah dimulai. Selamat belajar dan mengajar.',
    teks_selesai: 'Perhatian. Waktu pelajaran {label_tipe} pukul {jam} telah selesai. Terima kasih.',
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
    teks_sebelum: 'Perhatian. {menit} menit lagi kegiatan {label_tipe} akan dimulai pukul {jam}. Harap seluruh santri segera menuju majelis Al-Quran.',
    teks_mulai: 'Perhatian. Waktu kegiatan {label_tipe} pukul {jam} telah dimulai.',
    teks_selesai: 'Perhatian. Waktu kegiatan {label_tipe} pukul {jam} telah selesai. Terima kasih.',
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
    teks_sebelum: 'Perhatian. {menit} menit lagi kegiatan asrama pukul {jam} akan dimulai.',
    teks_mulai: 'Perhatian. Waktu kegiatan asrama pukul {jam} telah dimulai.',
    teks_selesai: 'Perhatian. Waktu kegiatan asrama pukul {jam} telah selesai.',
  },
  bahasa: 'id',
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

  return {
    aktif: Boolean(parsed.aktif),
    ikuti_mode_libur: parsed.ikuti_mode_libur !== undefined ? Boolean(parsed.ikuti_mode_libur) : true,
    lewati_jika_ada_kustom: parsed.lewati_jika_ada_kustom !== undefined ? Boolean(parsed.lewati_jika_ada_kustom) : true,
    madin: sanitizeTypeConfig(parsed.madin, DEFAULT_BELL_AUTO_SYNC_CONFIG.madin),
    quran: sanitizeTypeConfig(parsed.quran, DEFAULT_BELL_AUTO_SYNC_CONFIG.quran),
    kegiatan: sanitizeTypeConfig(parsed.kegiatan, DEFAULT_BELL_AUTO_SYNC_CONFIG.kegiatan),
    bahasa: sanitizeBahasa(parsed.bahasa),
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
