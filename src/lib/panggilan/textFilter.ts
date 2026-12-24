export const FILTER_UCAPAN_SETTING_KEY = 'filter_ucapan_tts';

export type FilterUcapanLangKey = 'id' | 'jv' | 'ar' | 'en';
export type FilterUcapanSource = 'bawaan_id' | 'bawaan_jv' | 'bawaan_ar' | 'bawaan_en' | 'kustom';

export interface FilterUcapanConfig {
  aktif: boolean;
  mode: 'block';
  gunakan_daftar_bawaan: boolean;
  saring_bahasa: Record<FilterUcapanLangKey, boolean>;
  kata_terlarang_tambahan: string[];
  kata_pengecualian: string[];
}

export interface TextFilterResult {
  blocked: boolean;
  matchedWords: string[];
  maskedWords: string[];
  matchedSources: FilterUcapanSource[];
  pesan: string;
}

export const FILTER_LANG_LABELS: Array<{ id: FilterUcapanLangKey; label: string }> = [
  { id: 'id', label: 'Indonesia' },
  { id: 'jv', label: 'Jawa' },
  { id: 'ar', label: 'Arab' },
  { id: 'en', label: 'Inggris' },
];

export const DEFAULT_BAD_WORDS_BY_LANG: Record<FilterUcapanLangKey, string[]> = {
  id: [
    'anjing', 'anjir', 'anjay', 'babi', 'bangsat', 'bajingan', 'keparat',
    'brengsek', 'sialan', 'kampret', 'bedebah', 'biadab', 'laknat',
    'kontol', 'memek', 'jembut', 'ngentot', 'entot', 'pepek', 'puki',
    'pukimak', 'peler', 'tetek', 'titit', 'toket', 'itil', 'pelacur',
    'lonte', 'perek', 'pecun', 'jablay', 'sundal', 'cabul', 'bokep',
    'porno', 'pantek', 'tai', 'taik', 'tahi', 'goblok', 'goblog',
    'tolol', 'idiot', 'dungu', 'bego', 'begok', 'banci', 'bencong',
    'anak haram', 'dasar babi', 'anjing kau', 'dasar anjing',
  ],
  jv: [
    'jancok', 'jancuk', 'juancok', 'juancuk', 'dancok', 'dancuk',
    'diancok', 'diancuk', 'coeg', 'cok', 'cuk', 'asu', 'matamu',
    'ndasmu', 'raimu', 'cocotmu', 'cangkemmu', 'gathel', 'gatel',
    'kimak', 'tempik', 'turuk', 'peli', 'peju', 'gendheng', 'gendeng',
    'edyan', 'koplak', 'koplok', 'pekok', 'kenthir', 'kentir', 'telek',
    'taek', 'tae', 'kirik', 'bedhes', 'bedes', 'sundel', 'mbokmu',
  ],
  ar: [
    'شرموط', 'شرموطة', 'قحبة', 'منيك', 'منيوك', 'نيك', 'طيز', 'عاهرة',
    'عرص', 'خول', 'فاجرة', 'سافل', 'حقير', 'غبي', 'أحمق', 'وقح',
    'متخلف', 'وسخ', 'كسمك', 'كس امك', 'كس اختك', 'ابن الكلب',
    'يا كلب', 'يا حمار', 'يا خنزير', 'يلعن ابوك', 'يلعن امك',
  ],
  en: [
    'fuck', 'fucking', 'fucker', 'motherfucker', 'shit', 'bullshit',
    'bitch', 'bastard', 'asshole', 'dick', 'cock', 'pussy', 'cunt',
    'whore', 'slut', 'slutty', 'faggot', 'nigger', 'nigga', 'retard',
    'stfu', 'wtf', 'dumbass', 'jackass', 'dipshit', 'son of a bitch',
    'porn', 'hentai', 'sex', 'sexy', 'boobs', 'penis', 'vagina',
  ],
};

export const DEFAULT_FILTER_WHITELIST: string[] = [
  'cek cok', 'cekcok', 'kocok', 'pantai', 'lantai', 'santai', 'partai',
  'rantai', 'bantai', 'intai', 'untai', 'kontrak', 'kontak', 'konten',
  'konteks', 'kontribusi', 'kontroversi', 'asuhan', 'asumsi', 'asuransi',
  'masuk', 'kasus', 'basuh', 'bangsa', 'bangsal', 'bangsawan', 'bangkai',
  'assalamualaikum', 'salam', 'class', 'pass', 'mass', 'bagus',
];

export const DEFAULT_FILTER_UCAPAN_CONFIG: FilterUcapanConfig = {
  aktif: true,
  mode: 'block',
  gunakan_daftar_bawaan: true,
  saring_bahasa: {
    id: true,
    jv: true,
    ar: true,
    en: true,
  },
  kata_terlarang_tambahan: [],
  kata_pengecualian: [],
};

export function parseFilterWordList(raw: unknown): string[] {
  let items: string[] = [];
  if (Array.isArray(raw)) {
    items = raw.map((v) => String(v ?? ''));
  } else if (typeof raw === 'string') {
    items = raw.split(/[\n,;،]+/);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = item.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean.slice(0, 80));
  }
  return out.slice(0, 500);
}

export function formatFilterWordList(list?: string[] | null): string {
  if (!Array.isArray(list) || list.length === 0) return '';
  return list.join('\n');
}

export function sanitizeFilterUcapanConfig(raw: unknown): FilterUcapanConfig {
  let parsed: any = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return cloneDefaultFilterConfig();
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return cloneDefaultFilterConfig();
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return cloneDefaultFilterConfig();
  }

  const langRaw = parsed.saring_bahasa && typeof parsed.saring_bahasa === 'object' ? parsed.saring_bahasa : {};
  return {
    aktif: parsed.aktif !== undefined ? Boolean(parsed.aktif) : true,
    mode: 'block',
    gunakan_daftar_bawaan:
      parsed.gunakan_daftar_bawaan !== undefined ? Boolean(parsed.gunakan_daftar_bawaan) : true,
    saring_bahasa: {
      id: langRaw.id !== undefined ? Boolean(langRaw.id) : true,
      jv: langRaw.jv !== undefined ? Boolean(langRaw.jv) : true,
      ar: langRaw.ar !== undefined ? Boolean(langRaw.ar) : true,
      en: langRaw.en !== undefined ? Boolean(langRaw.en) : true,
    },
    kata_terlarang_tambahan: parseFilterWordList(parsed.kata_terlarang_tambahan),
    kata_pengecualian: parseFilterWordList(parsed.kata_pengecualian),
  };
}

function cloneDefaultFilterConfig(): FilterUcapanConfig {
  return {
    ...DEFAULT_FILTER_UCAPAN_CONFIG,
    saring_bahasa: { ...DEFAULT_FILTER_UCAPAN_CONFIG.saring_bahasa },
    kata_terlarang_tambahan: [],
    kata_pengecualian: [],
  };
}

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  '$': 's',
  '!': 'i',
};

function stripInvisibleAndDiacritics(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\uFEFF]/g, '')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

function collapseRepeats(word: string): string {
  return word.replace(/(.)\1+/gu, '$1');
}

function normalizeToken(raw: string): string {
  let clean = stripInvisibleAndDiacritics(raw);
  // Terapkan pemetaan leetspeak hanya jika token mengandung minimal 1 huruf Latin
  // supaya angka jam/tanggal (mis. 07:00, 14, 2026) tidak pernah berubah menjadi kata.
  if (/[a-z]/.test(clean)) {
    clean = clean.replace(/[013457@$!]/g, (ch) => LEET_MAP[ch] || ch);
  }
  clean = clean.replace(/[^\p{L}\p{N}]+/gu, '');
  return collapseRepeats(clean);
}

function tokenizeNormalized(text: string): string[] {
  const pre = stripInvisibleAndDiacritics(text);
  // Pertahankan tanda hubung/titik/bintang di dalam 1 token sementara agar j.a.n.c.o.k bisa dikenali.
  const chunks = pre.split(/[\s,;:!?/()[\]{}"'“”‘’«»،؛؟]+/).filter(Boolean);
  const tokens: string[] = [];
  for (const chunk of chunks) {
    const normalized = normalizeToken(chunk);
    if (normalized) tokens.push(normalized);
  }
  return tokens;
}

function tokenizeEntry(phrase: string): string[] {
  return tokenizeNormalized(phrase);
}

export function maskFilteredWord(word: string): string {
  const clean = String(word || '').trim();
  if (!clean) return '***';
  const chars = Array.from(clean);
  if (chars.length <= 2) return `${chars[0]}*`;
  if (chars.length <= 4) return `${chars[0]}${'*'.repeat(chars.length - 2)}${chars[chars.length - 1]}`;
  return `${chars[0]}${'*'.repeat(Math.min(chars.length - 2, 5))}${chars[chars.length - 1]}`;
}

interface NormalizedEntry {
  raw: string;
  tokens: string[];
  joined: string;
  source: FilterUcapanSource;
}

function buildEntries(config: FilterUcapanConfig): {
  badSingle: Map<string, NormalizedEntry>;
  badPhrases: NormalizedEntry[];
  whiteSingle: Set<string>;
  whitePhrases: string[][];
} {
  const badSingle = new Map<string, NormalizedEntry>();
  const badPhrases: NormalizedEntry[] = [];

  const registerBad = (word: string, source: FilterUcapanSource) => {
    const tokens = tokenizeEntry(word);
    if (tokens.length === 0) return;
    const entry: NormalizedEntry = {
      raw: word.trim(),
      tokens,
      joined: tokens.join(''),
      source,
    };
    if (tokens.length === 1) {
      if (!badSingle.has(tokens[0])) {
        badSingle.set(tokens[0], entry);
      }
    } else {
      badPhrases.push(entry);
    }
  };

  if (config.gunakan_daftar_bawaan) {
    (['id', 'jv', 'ar', 'en'] as FilterUcapanLangKey[]).forEach((lang) => {
      if (config.saring_bahasa[lang]) {
        const source = `bawaan_${lang}` as FilterUcapanSource;
        for (const w of DEFAULT_BAD_WORDS_BY_LANG[lang]) {
          registerBad(w, source);
        }
      }
    });
  }

  for (const custom of config.kata_terlarang_tambahan) {
    registerBad(custom, 'kustom');
  }

  const whiteSingle = new Set<string>();
  const whitePhrases: string[][] = [];

  const registerWhite = (word: string) => {
    const tokens = tokenizeEntry(word);
    if (tokens.length === 0) return;
    if (tokens.length === 1) whiteSingle.add(tokens[0]);
    else whitePhrases.push(tokens);
  };

  for (const w of DEFAULT_FILTER_WHITELIST) registerWhite(w);
  for (const w of config.kata_pengecualian) registerWhite(w);

  // Urutkan frasa panjang terlebih dahulu
  whitePhrases.sort((a, b) => b.length - a.length);
  badPhrases.sort((a, b) => b.tokens.length - a.tokens.length);

  return { badSingle, badPhrases, whiteSingle, whitePhrases };
}

function buildBlockedMessage(maskedWords: string[]): string {
  const sample = maskedWords.slice(0, 3).join(', ');
  if (sample) {
    return `Maaf, teks mengandung kata yang tidak pantas (${sample}) untuk disiarkan melalui sistem TOA / TTS pondok. Mohon perbaiki redaksi dengan bahasa yang sopan.`;
  }
  return 'Maaf, teks mengandung kata yang tidak pantas untuk disiarkan melalui sistem TOA / TTS pondok. Mohon perbaiki redaksi dengan bahasa yang sopan.';
}

/**
 * Memeriksa 1 teks (atau gabungan beberapa kolom teks) terhadap filter ucapan multibahasa.
 * Mengabaikan angka murni, tanda baca normal, dan kata/frasa pengecualian (whitelist).
 */
export function checkTextFilter(
  input: string | Array<string | null | undefined>,
  config: FilterUcapanConfig = DEFAULT_FILTER_UCAPAN_CONFIG
): TextFilterResult {
  if (!config.aktif) {
    return { blocked: false, matchedWords: [], maskedWords: [], matchedSources: [], pesan: '' };
  }

  const texts = Array.isArray(input) ? input : [input];
  const nonEmpty = texts.map((t) => String(t ?? '').trim()).filter(Boolean);
  if (nonEmpty.length === 0) {
    return { blocked: false, matchedWords: [], maskedWords: [], matchedSources: [], pesan: '' };
  }

  const { badSingle, badPhrases, whiteSingle, whitePhrases } = buildEntries(config);
  if (badSingle.size === 0 && badPhrases.length === 0) {
    return { blocked: false, matchedWords: [], maskedWords: [], matchedSources: [], pesan: '' };
  }

  const matchedRawSet = new Set<string>();
  const matchedSourceSet = new Set<FilterUcapanSource>();

  const recordMatch = (entry: NormalizedEntry) => {
    matchedRawSet.add(entry.raw);
    matchedSourceSet.add(entry.source);
  };

  for (const text of nonEmpty) {
    const tokens = tokenizeNormalized(text);
    if (tokens.length === 0) continue;

    // 1. Tandai token yang dilindungi frasa whitelist (mis. "cek cok")
    const skipped = new Array<boolean>(tokens.length).fill(false);
    for (const wp of whitePhrases) {
      if (wp.length > tokens.length) continue;
      for (let i = 0; i <= tokens.length - wp.length; i++) {
        let ok = true;
        for (let j = 0; j < wp.length; j++) {
          if (tokens[i + j] !== wp[j]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          for (let j = 0; j < wp.length; j++) skipped[i + j] = true;
        }
      }
    }

    // 2. Cek frasa terlarang multi-kata (mis. "anak haram", "son of a bitch", "ابن الكلب")
    for (const bp of badPhrases) {
      const len = bp.tokens.length;
      if (len > tokens.length) continue;
      for (let i = 0; i <= tokens.length - len; i++) {
        let allMatch = true;
        let allSkipped = true;
        for (let j = 0; j < len; j++) {
          if (tokens[i + j] !== bp.tokens[j]) {
            allMatch = false;
            break;
          }
          if (!skipped[i + j]) allSkipped = false;
        }
        if (allMatch && !allSkipped) {
          recordMatch(bp);
        }
      }
    }

    // 3. Cek tiap token tunggal (juga tahan terhadap j.a.n.c.o.k & jancooook)
    for (let i = 0; i < tokens.length; i++) {
      if (skipped[i]) continue;
      const tok = tokens[i];
      if (whiteSingle.has(tok)) continue;
      const hit = badSingle.get(tok);
      if (hit) {
        recordMatch(hit);
      }
    }

    // 4. Cek penghindaran dengan spasi per huruf (mis. "j a n c o k" / "a s u")
    let i = 0;
    while (i < tokens.length) {
      if (skipped[i] || Array.from(tokens[i]).length !== 1) {
        i++;
        continue;
      }
      let end = i;
      while (end < tokens.length && !skipped[end] && Array.from(tokens[end]).length === 1) {
        end++;
      }
      if (end - i >= 3) {
        const merged = collapseRepeats(tokens.slice(i, end).join(''));
        if (!whiteSingle.has(merged)) {
          const hit = badSingle.get(merged);
          if (hit) recordMatch(hit);
        }
      }
      i = end;
    }

    // 5. Cek penghindaran dengan tanda hubung / titik / garis bawah di dalam satu kata panjang
    // (sekaligus menangkap frasa seperti "dasar-anjing" maupun "j*a*n*c*o*k")
    const strippedPunctChunks = stripInvisibleAndDiacritics(text)
      .split(/\s+/)
      .filter(Boolean);
    for (const chunk of strippedPunctChunks) {
      if (!/[.\-*_@#]/.test(chunk)) continue;
      const collapsed = normalizeToken(chunk);
      if (collapsed && !whiteSingle.has(collapsed)) {
        const hit = badSingle.get(collapsed);
        if (hit) recordMatch(hit);
      }
      const subTokens = chunk
        .split(/[.\-*_@#]+/)
        .map((s) => normalizeToken(s))
        .filter(Boolean);
      if (subTokens.length > 1) {
        const isWhitelistedPhrase = whitePhrases.some(
          (wp) => wp.length === subTokens.length && wp.every((t, idx) => t === subTokens[idx])
        );
        if (!isWhitelistedPhrase) {
          for (const st of subTokens) {
            if (whiteSingle.has(st)) continue;
            const subHit = badSingle.get(st);
            if (subHit) recordMatch(subHit);
          }
        }
      }
    }
  }

  if (matchedRawSet.size === 0) {
    return { blocked: false, matchedWords: [], maskedWords: [], matchedSources: [], pesan: '' };
  }

  const matchedWords = Array.from(matchedRawSet);
  const maskedWords = matchedWords.map(maskFilteredWord);
  const matchedSources = Array.from(matchedSourceSet);
  return {
    blocked: true,
    matchedWords,
    maskedWords,
    matchedSources,
    pesan: buildBlockedMessage(maskedWords),
  };
}
