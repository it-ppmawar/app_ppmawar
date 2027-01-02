import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import {
  AZURE_NEURAL_VOICES,
  DEFAULT_GEMINI_TTS_MODEL,
  DEFAULT_TTS_ENGINE_CONFIG,
  escapeXml,
  GOOGLE_CLOUD_VOICES,
  normalizeTtsVoice,
  sanitizeTtsEngineConfig,
  TTS_ENGINE_SETTING_KEY,
  TtsEngineConfig,
  TtsProviderId,
  TtsVoiceGender,
} from './ttsConfig';

export interface TtsSynthesisResult {
  buffer: Buffer;
  provider: TtsProviderId;
  nativeVoice: boolean;
  cacheHit: boolean;
  contentType: string;
}

/** Deteksi jenis audio dari header berkas (WAV dari Gemini, MP3 dari provider lain). */
export function detectAudioMime(buf: Buffer): string {
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    return 'audio/wav';
  }
  return 'audio/mpeg';
}

function cacheFileExt(provider: TtsProviderId): string {
  return provider === 'gemini' ? 'wav' : 'mp3';
}

const CONFIG_CACHE_TTL_MS = 15_000;
const PROVIDER_COOLDOWN_MS = 15 * 60 * 1000; // 15 menit cooldown saat kuota harian/auth gagal
const GEMINI_RPM_COOLDOWN_MS = 90 * 1000; // 90 detik default saat kuota per menit Gemini kena 429
const FALLBACK_MEM_TTL_MS = 60 * 60 * 1000;  // 1 jam hanya di RAM untuk fallback agar cepat upgrade
const MAX_MEM_ENTRIES = 200;
const DISK_CACHE_ROOT = path.join(os.tmpdir(), 'ppmawar-tts-cache');
const TTS_USAGE_SETTING_KEY = 'tts_usage_stats';

type CooldownReason = 'daily_quota' | 'minute_quota' | 'auth' | 'other' | null;

interface ProviderHealth {
  cooldownUntil: number;
  cooldownReason: CooldownReason;
  lastStatus: number | null;
  lastError: string | null;
  lastErrorAt: string | null;
  lastSuccessAt: string | null;
}

interface TtsUsageStats {
  date_pt: string;
  gemini_requests_today: number;
  gemini_success_today: number;
  gemini_cache_hits_today: number;
  gemini_429_today: number;
  last_error_status: number | null;
  last_error_message: string | null;
  last_error_at: string | null;
  last_success_at: string | null;
  last_provider_used: TtsProviderId | null;
  active_model: string | null;
}

function getPacificDateKey(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function createEmptyUsageStats(datePt = getPacificDateKey()): TtsUsageStats {
  return {
    date_pt: datePt,
    gemini_requests_today: 0,
    gemini_success_today: 0,
    gemini_cache_hits_today: 0,
    gemini_429_today: 0,
    last_error_status: null,
    last_error_message: null,
    last_error_at: null,
    last_success_at: null,
    last_provider_used: null,
    active_model: null,
  };
}

let cachedDbConfig: TtsEngineConfig | null = null;
let cachedDbConfigAt = 0;

let usageStatsLoaded = false;
let usageStats: TtsUsageStats = createEmptyUsageStats();
let usageFlushTimer: ReturnType<typeof setTimeout> | null = null;
const geminiCallTimestamps: number[] = [];

const providerHealthMap = new Map<TtsProviderId, ProviderHealth>();

function getOrCreateHealth(provider: TtsProviderId): ProviderHealth {
  let h = providerHealthMap.get(provider);
  if (!h) {
    h = {
      cooldownUntil: 0,
      cooldownReason: null,
      lastStatus: null,
      lastError: null,
      lastErrorAt: null,
      lastSuccessAt: null,
    };
    providerHealthMap.set(provider, h);
  }
  return h;
}

function ensureUsageDateCurrent(): void {
  const todayPt = getPacificDateKey();
  if (usageStats.date_pt !== todayPt) {
    usageStats = {
      ...createEmptyUsageStats(todayPt),
      last_provider_used: usageStats.last_provider_used,
      active_model: usageStats.active_model,
    };
  }
}

async function ensureUsageStatsLoaded(): Promise<void> {
  if (usageStatsLoaded) {
    ensureUsageDateCurrent();
    return;
  }
  usageStatsLoaded = true;
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = ? LIMIT 1',
      [TTS_USAGE_SETTING_KEY]
    );
    if (rows.length > 0 && rows[0].nilai) {
      const parsed = JSON.parse(String(rows[0].nilai));
      if (parsed && typeof parsed === 'object') {
        const todayPt = getPacificDateKey();
        if (parsed.date_pt === todayPt) {
          usageStats = {
            ...createEmptyUsageStats(todayPt),
            gemini_requests_today: Number(parsed.gemini_requests_today) || 0,
            gemini_success_today: Number(parsed.gemini_success_today) || 0,
            gemini_cache_hits_today: Number(parsed.gemini_cache_hits_today) || 0,
            gemini_429_today: Number(parsed.gemini_429_today) || 0,
            last_error_status: parsed.last_error_status ?? null,
            last_error_message: parsed.last_error_message ?? null,
            last_error_at: parsed.last_error_at ?? null,
            last_success_at: parsed.last_success_at ?? null,
            last_provider_used: parsed.last_provider_used ?? null,
            active_model: parsed.active_model ?? null,
          };
        } else {
          usageStats = {
            ...createEmptyUsageStats(todayPt),
            active_model: parsed.active_model ?? null,
          };
        }
      }
    }
  } catch {
    // Non-fatal bila tabel belum siap
  }
}

function scheduleUsageFlush(): void {
  if (usageFlushTimer) return;
  usageFlushTimer = setTimeout(async () => {
    usageFlushTimer = null;
    try {
      await pool.execute(
        'INSERT INTO pengaturan_absensi_otomatis (nama_pengaturan, nilai) VALUES (?, ?) ON DUPLICATE KEY UPDATE nilai = ?',
        [TTS_USAGE_SETTING_KEY, JSON.stringify(usageStats), JSON.stringify(usageStats)]
      );
    } catch {
      // Non-fatal
    }
  }, 1500);
}

function recordGeminiAttempt(): void {
  ensureUsageDateCurrent();
  const now = Date.now();
  geminiCallTimestamps.push(now);
  while (geminiCallTimestamps.length > 0 && now - geminiCallTimestamps[0] > 60_000) {
    geminiCallTimestamps.shift();
  }
  usageStats.gemini_requests_today += 1;
  scheduleUsageFlush();
}

function recordProviderSuccess(provider: TtsProviderId, cacheHit: boolean, activeModel?: string): void {
  ensureUsageDateCurrent();
  const nowIso = new Date().toISOString();
  const h = getOrCreateHealth(provider);
  h.lastStatus = 200;
  h.lastSuccessAt = nowIso;
  if (!cacheHit) {
    h.cooldownUntil = 0;
    h.cooldownReason = null;
    h.lastError = null;
  }
  usageStats.last_provider_used = provider;
  if (provider === 'gemini') {
    if (cacheHit) {
      usageStats.gemini_cache_hits_today += 1;
    } else {
      usageStats.gemini_success_today += 1;
      usageStats.last_success_at = nowIso;
      usageStats.last_error_status = null;
      usageStats.last_error_message = null;
    }
    if (activeModel) {
      usageStats.active_model = activeModel;
    }
  }
  scheduleUsageFlush();
}

function recordProviderError(provider: TtsProviderId, status: number, errText?: string): void {
  ensureUsageDateCurrent();
  const nowIso = new Date().toISOString();
  const shortMsg = String(errText || '').replace(/\s+/g, ' ').trim().slice(0, 260);
  const h = getOrCreateHealth(provider);
  h.lastStatus = status;
  h.lastError = shortMsg || `HTTP ${status}`;
  h.lastErrorAt = nowIso;

  if (provider === 'gemini') {
    if (status === 429) {
      usageStats.gemini_429_today += 1;
    }
    usageStats.last_error_status = status;
    usageStats.last_error_message = shortMsg || `HTTP ${status}`;
    usageStats.last_error_at = nowIso;
    scheduleUsageFlush();
  }
}

interface MemCacheEntry {
  buffer: Buffer;
  provider: TtsProviderId;
  nativeVoice: boolean;
  expiresAt: number; // 0 = no expiry
}
const memCache = new Map<string, MemCacheEntry>();

export function invalidateTtsEngineCache(): void {
  cachedDbConfig = null;
  cachedDbConfigAt = 0;
  providerHealthMap.clear();
}

function isProviderCoolingDown(provider: TtsProviderId): boolean {
  const h = providerHealthMap.get(provider);
  if (!h || !h.cooldownUntil) return false;
  if (Date.now() >= h.cooldownUntil) {
    h.cooldownUntil = 0;
    h.cooldownReason = null;
    return false;
  }
  return true;
}

function markProviderCooldown(provider: TtsProviderId, status: number, errText?: string): void {
  const rawErr = String(errText || '');
  recordProviderError(provider, status, rawErr);

  if (status === 401 || status === 403 || status === 429) {
    const h = getOrCreateHealth(provider);
    let ms = PROVIDER_COOLDOWN_MS;
    let reason: CooldownReason = status === 429 ? 'daily_quota' : 'auth';

    if (provider === 'gemini' && status === 429) {
      const isDaily = /per\s*day|daily|PerDay|requests_per_day/i.test(rawErr);
      if (isDaily) {
        ms = PROVIDER_COOLDOWN_MS;
        reason = 'daily_quota';
      } else {
        reason = 'minute_quota';
        const retryMatch = rawErr.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
        if (retryMatch) {
          const sec = Math.ceil(parseFloat(retryMatch[1]));
          ms = Math.min(Math.max(sec, 15), 180) * 1000;
        } else {
          ms = GEMINI_RPM_COOLDOWN_MS;
        }
      }
    }

    h.cooldownUntil = Date.now() + ms;
    h.cooldownReason = reason;
    console.warn(
      `[TTS Engine] Provider ${provider} masuk cooldown ${Math.round(ms / 1000)} detik (HTTP ${status}, ${reason}).`
    );
  }
}

export async function getTtsStatusSnapshot() {
  await ensureUsageStatsLoaded();
  const cfg = await getEffectiveTtsConfig();
  const now = Date.now();
  while (geminiCallTimestamps.length > 0 && now - geminiCallTimestamps[0] > 60_000) {
    geminiCallTimestamps.shift();
  }

  const formatHealth = (provider: TtsProviderId) => {
    const h = providerHealthMap.get(provider);
    const active = Boolean(h && h.cooldownUntil > now);
    return {
      cooling_down: active,
      cooldown_reason: active ? h?.cooldownReason || 'other' : null,
      cooldown_remaining_sec: active && h ? Math.ceil((h.cooldownUntil - now) / 1000) : 0,
      cooldown_until_iso: active && h ? new Date(h.cooldownUntil).toISOString() : null,
      last_status: h?.lastStatus ?? null,
      last_error: h?.lastError ?? null,
      last_error_at: h?.lastErrorAt ?? null,
      last_success_at: h?.lastSuccessAt ?? null,
    };
  };

  return {
    prioritas: cfg.prioritas,
    configured: {
      gemini: Boolean(cfg.gemini_api_key),
      google_cloud: Boolean(cfg.google_api_key),
      azure: Boolean(cfg.azure_speech_key),
    },
    gemini_model_requested: cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL,
    gemini_model_active:
      resolvedGeminiModel && resolvedGeminiModel.requested === (cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL)
        ? resolvedGeminiModel.actual
        : usageStats.active_model || cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL,
    gemini_voice_pria: cfg.gemini_voice_pria,
    gemini_voice_wanita: cfg.gemini_voice_wanita,
    usage: {
      ...usageStats,
      gemini_rpm_last_60s: geminiCallTimestamps.length,
    },
    health: {
      gemini: formatHealth('gemini'),
      'google-cloud': formatHealth('google-cloud'),
      azure: formatHealth('azure'),
    },
    mem_cache_entries: memCache.size,
  };
}

async function getEffectiveTtsConfig(): Promise<TtsEngineConfig> {
  if (!cachedDbConfig || Date.now() - cachedDbConfigAt >= CONFIG_CACHE_TTL_MS) {
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = ? LIMIT 1',
        [TTS_ENGINE_SETTING_KEY]
      );
      cachedDbConfig =
        rows.length > 0 && rows[0].nilai
          ? sanitizeTtsEngineConfig(rows[0].nilai)
          : { ...DEFAULT_TTS_ENGINE_CONFIG };
      cachedDbConfigAt = Date.now();
    } catch {
      cachedDbConfig = cachedDbConfig || { ...DEFAULT_TTS_ENGINE_CONFIG };
    }
  }

  return {
    gemini_api_key:
      process.env.GEMINI_TTS_API_KEY?.trim() ||
      cachedDbConfig.gemini_api_key ||
      process.env.GEMINI_API_KEY?.trim() ||
      '',
    gemini_voice_pria: cachedDbConfig.gemini_voice_pria || DEFAULT_TTS_ENGINE_CONFIG.gemini_voice_pria,
    gemini_voice_wanita: cachedDbConfig.gemini_voice_wanita || DEFAULT_TTS_ENGINE_CONFIG.gemini_voice_wanita,
    gemini_model: process.env.GEMINI_TTS_MODEL?.trim() || cachedDbConfig.gemini_model || DEFAULT_GEMINI_TTS_MODEL,
    google_api_key: process.env.GOOGLE_TTS_API_KEY?.trim() || cachedDbConfig.google_api_key || '',
    azure_speech_key: process.env.AZURE_SPEECH_KEY?.trim() || cachedDbConfig.azure_speech_key || '',
    azure_region:
      process.env.AZURE_SPEECH_REGION?.trim().toLowerCase() ||
      cachedDbConfig.azure_region ||
      'southeastasia',
    prioritas: cachedDbConfig.prioritas || DEFAULT_TTS_ENGINE_CONFIG.prioritas,
  };
}

export function splitTtsTextIntoChunks(text: string, maxLength = 180): string[] {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (clean.length <= maxLength) return [clean];

  const sentences = clean.split(/(?<=[.!?,\u06D4\u060C])\s+/);
  const chunks: string[] = [];
  let currentChunk = '';

  for (const sentence of sentences) {
    if ((currentChunk + ' ' + sentence).trim().length <= maxLength) {
      currentChunk = (currentChunk + ' ' + sentence).trim();
    } else {
      if (currentChunk) chunks.push(currentChunk);
      if (sentence.length > maxLength) {
        const words = sentence.split(' ');
        let wordChunk = '';
        for (const word of words) {
          if ((wordChunk + ' ' + word).trim().length <= maxLength) {
            wordChunk = (wordChunk + ' ' + word).trim();
          } else {
            if (wordChunk) chunks.push(wordChunk);
            wordChunk = word;
          }
        }
        currentChunk = wordChunk;
      } else {
        currentChunk = sentence;
      }
    }
  }
  if (currentChunk) chunks.push(currentChunk);
  return chunks.filter((c) => c.length > 0);
}

function makeCacheKey(provider: TtsProviderId, lang: string, voice: TtsVoiceGender, text: string): string {
  const normalized = text.trim().replace(/\s+/g, ' ');
  return crypto
    .createHash('sha256')
    .update(`${provider}|${lang}|${voice}|${normalized}`)
    .digest('hex');
}

function setMemCache(key: string, entry: MemCacheEntry): void {
  if (memCache.has(key)) {
    memCache.delete(key);
  } else if (memCache.size >= MAX_MEM_ENTRIES) {
    const oldestKey = memCache.keys().next().value;
    if (oldestKey) memCache.delete(oldestKey);
  }
  memCache.set(key, entry);
}

async function readCachedAudio(
  provider: TtsProviderId,
  lang: string,
  voice: TtsVoiceGender,
  text: string
): Promise<Buffer | null> {
  const key = makeCacheKey(provider, lang, voice, text);
  const mem = memCache.get(key);
  if (mem) {
    if (mem.expiresAt === 0 || Date.now() < mem.expiresAt) {
      // Refresh LRU position
      memCache.delete(key);
      memCache.set(key, mem);
      return mem.buffer;
    }
    memCache.delete(key);
  }

  // Fallback tidak disimpan permanen di disk agar otomatis naik kelas begitu Google/Azure siap
  if (provider === 'fallback-translate') return null;

  try {
    const filePath = path.join(DISK_CACHE_ROOT, provider, `${key}.${cacheFileExt(provider)}`);
    const buf = await fs.readFile(filePath);
    if (buf.length > 512) {
      setMemCache(key, { buffer: buf, provider, nativeVoice: true, expiresAt: 0 });
      return buf;
    }
  } catch {
    // Miss
  }
  return null;
}

async function writeCachedAudio(
  provider: TtsProviderId,
  lang: string,
  voice: TtsVoiceGender,
  text: string,
  buffer: Buffer
): Promise<void> {
  if (buffer.length <= 512) return;
  const key = makeCacheKey(provider, lang, voice, text);
  const isFallback = provider === 'fallback-translate';
  setMemCache(key, {
    buffer,
    provider,
    nativeVoice: !isFallback,
    expiresAt: isFallback ? Date.now() + FALLBACK_MEM_TTL_MS : 0,
  });

  if (isFallback) return;

  try {
    const dir = path.join(DISK_CACHE_ROOT, provider);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${key}.${cacheFileExt(provider)}`), buffer);
  } catch {
    // Non-fatal bila direktori temp tidak bisa ditulis
  }
}

// ==================== Gemini TTS (Google AI Studio — gratis, tanpa kartu) ====================

let resolvedGeminiModel: { requested: string; actual: string } | null = null;

function pcmToWav(pcm: Buffer, sampleRate: number, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Cari model TTS yang tersedia bila nama model bawaan sudah diganti Google. */
async function discoverGeminiTtsModel(apiKey: string, exclude: string): Promise<string | null> {
  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
      {
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
    };
    const candidates = (json.models || [])
      .filter(
        (m) =>
          m.name &&
          /tts/i.test(m.name) &&
          (m.supportedGenerationMethods || []).includes('generateContent')
      )
      .map((m) => String(m.name).replace(/^models\//, ''))
      .filter((n) => n !== exclude);
    if (candidates.length === 0) return null;
    // Utamakan varian flash (kuota gratis lebih longgar) dibanding pro
    const flash = candidates.find((n) => /flash/i.test(n) && !/lite/i.test(n));
    return flash || candidates.find((n) => /flash/i.test(n)) || candidates[0];
  } catch {
    return null;
  }
}

async function callGeminiTts(
  model: string,
  apiKey: string,
  prompt: string,
  voiceName: string
): Promise<{ status: number; pcm?: Buffer; sampleRate?: number; errText?: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  recordGeminiAttempt();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName } },
        },
      },
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { status: res.status, errText };
  }

  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[];
  };
  const parts = json.candidates?.[0]?.content?.parts || [];
  const audioParts = parts.filter((p) => p.inlineData?.data);
  if (audioParts.length === 0) {
    return { status: 200, errText: 'Gemini TTS tidak mengembalikan audio' };
  }
  const mime = audioParts[0].inlineData?.mimeType || '';
  const rateMatch = mime.match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
  const pcm = Buffer.concat(audioParts.map((p) => Buffer.from(p.inlineData!.data!, 'base64')));
  return { status: 200, pcm, sampleRate };
}

async function synthesizeGemini(
  text: string,
  lang: 'id' | 'ar' | 'jv' | 'en',
  voice: TtsVoiceGender,
  cfg: TtsEngineConfig
): Promise<Buffer> {
  const apiKey = cfg.gemini_api_key;
  const voiceName = voice === 'wanita' ? cfg.gemini_voice_wanita : cfg.gemini_voice_pria;
  const requestedModel = cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL;
  let model =
    resolvedGeminiModel && resolvedGeminiModel.requested === requestedModel
      ? resolvedGeminiModel.actual
      : requestedModel;

  const langHint =
    lang === 'ar'
      ? 'in fluent Arabic'
      : lang === 'jv'
        ? 'in natural Javanese (Indonesian accent)'
        : lang === 'en'
          ? 'in natural English'
          : 'in natural Indonesian (Bahasa Indonesia)';

  const chunks = splitTtsTextIntoChunks(text, 1500);
  const pcmParts: Buffer[] = [];
  let sampleRate = 24000;

  for (const chunk of chunks) {
    const styledPrompt = `Read the following announcement aloud ${langHint}, with a clear, calm, warm and natural tone at a steady pace:\n\n${chunk}`;
    let result = await callGeminiTts(model, apiKey, styledPrompt, voiceName);

    // Model sudah dipensiunkan / diganti nama → cari otomatis model TTS terbaru
    if (result.status === 404 || (result.status === 400 && /model/i.test(result.errText || '') && /not found|not supported/i.test(result.errText || ''))) {
      const discovered = await discoverGeminiTtsModel(apiKey, model);
      if (discovered) {
        console.warn(`[TTS Engine] Model Gemini "${model}" tidak tersedia, beralih ke "${discovered}".`);
        model = discovered;
        resolvedGeminiModel = { requested: requestedModel, actual: discovered };
        result = await callGeminiTts(model, apiKey, styledPrompt, voiceName);
      }
    }

    // Sesekali model TTS gagal memproduksi audio / menolak instruksi gaya → ulangi dengan teks murni
    if ((result.status === 200 && !result.pcm) || result.status === 400) {
      result = await callGeminiTts(model, apiKey, chunk, voiceName);
    }
    if (result.status === 500 || result.status === 503) {
      await new Promise((r) => setTimeout(r, 800));
      result = await callGeminiTts(model, apiKey, chunk, voiceName);
    }

    if (result.status !== 200 || !result.pcm) {
      if (result.status !== 200) {
        markProviderCooldown('gemini', result.status, result.errText);
      } else {
        recordProviderError('gemini', 200, result.errText || 'Gemini TTS mengembalikan audio kosong');
      }
      throw new Error(
        `Gemini TTS HTTP ${result.status}: ${String(result.errText || 'audio kosong').slice(0, 220)}`
      );
    }
    sampleRate = result.sampleRate || sampleRate;
    pcmParts.push(result.pcm);
  }

  const wav = pcmToWav(Buffer.concat(pcmParts), sampleRate);
  if (wav.length <= 1024) {
    throw new Error('Gemini TTS mengembalikan audio kosong');
  }
  usageStats.active_model = model;
  return wav;
}

async function synthesizeGoogleCloud(
  text: string,
  lang: 'id' | 'ar' | 'en',
  voice: TtsVoiceGender,
  apiKey: string
): Promise<Buffer> {
  const voiceSpec = GOOGLE_CLOUD_VOICES[lang];
  const chunks = splitTtsTextIntoChunks(text, 1200);
  const buffers: Buffer[] = [];

  for (const chunk of chunks) {
    const url = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: { text: chunk },
        voice: {
          languageCode: voiceSpec.languageCode,
          name: voiceSpec[voice],
        },
        audioConfig: {
          audioEncoding: 'MP3',
          speakingRate: 1.0,
          pitch: 0.0,
        },
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      markProviderCooldown('google-cloud', res.status, errText);
      throw new Error(`Google Cloud TTS HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }

    const json = (await res.json()) as { audioContent?: string };
    if (!json.audioContent) {
      throw new Error('Google Cloud TTS mengembalikan audio kosong');
    }
    buffers.push(Buffer.from(json.audioContent, 'base64'));
  }

  return Buffer.concat(buffers);
}

async function synthesizeAzureSpeech(
  text: string,
  lang: 'id' | 'ar' | 'jv' | 'en',
  voice: TtsVoiceGender,
  apiKey: string,
  region: string
): Promise<Buffer> {
  const voiceSpec = AZURE_NEURAL_VOICES[lang];
  const ssml = `<speak version="1.0" xml:lang="${voiceSpec.locale}"><voice xml:lang="${voiceSpec.locale}" name="${voiceSpec[voice]}">${escapeXml(text.trim())}</voice></speak>`;
  const url = `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': apiKey,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'PpMawarTOA',
    },
    body: ssml,
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    markProviderCooldown('azure', res.status, errText);
    throw new Error(`Azure Speech HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const ab = await res.arrayBuffer();
  const buf = Buffer.from(ab);
  if (buf.length <= 512) {
    throw new Error('Azure Speech mengembalikan audio kosong');
  }
  return buf;
}

async function synthesizeTranslateFallback(text: string, lang: string): Promise<Buffer> {
  const chunks = splitTtsTextIntoChunks(text, 180);
  const buffers: Buffer[] = [];

  for (const chunk of chunks) {
    const googleTtsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=${encodeURIComponent(lang)}&client=tw-ob`;
    const res = await fetch(googleTtsUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'audio/mpeg, audio/*',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      console.error(`[TTS Fallback Error] Chunk fetch failed with status: ${res.status}`);
      continue;
    }

    buffers.push(Buffer.from(await res.arrayBuffer()));
  }

  if (buffers.length === 0) {
    throw new Error('Failed to generate audio chunks');
  }
  return Buffer.concat(buffers);
}

export async function synthesizeTtsAudio(params: {
  text: string;
  lang: string;
  voice?: string | null;
  forceProvider?: TtsProviderId | null;
  refresh?: boolean;
}): Promise<TtsSynthesisResult> {
  await ensureUsageStatsLoaded();
  const cleanText = String(params.text || '').trim().replace(/\s+/g, ' ');
  const rawLang = String(params.lang || 'id').trim().toLowerCase();
  const lang: 'id' | 'ar' | 'jv' | 'en' =
    rawLang === 'ar' || rawLang === 'en' || rawLang === 'jv' ? rawLang : 'id';
  const voice = normalizeTtsVoice(params.voice);
  const cfg = await getEffectiveTtsConfig();

  let chain: TtsProviderId[];
  if (params.forceProvider) {
    chain = [params.forceProvider];
  } else if (cfg.prioritas === 'azure_first') {
    chain = ['azure', 'gemini', 'google-cloud', 'fallback-translate'];
  } else if (cfg.prioritas === 'google_first') {
    chain = ['google-cloud', 'gemini', 'azure', 'fallback-translate'];
  } else {
    chain = ['gemini', 'google-cloud', 'azure', 'fallback-translate'];
  }

  for (const provider of chain) {
    if (provider === 'gemini') {
      if (!cfg.gemini_api_key) {
        if (params.forceProvider) {
          throw new Error('Gemini API Key (Google AI Studio) belum dikonfigurasi.');
        }
        continue;
      }
    }
    if (provider === 'google-cloud') {
      if (!cfg.google_api_key || lang === 'jv') {
        if (params.forceProvider) {
          throw new Error(
            lang === 'jv'
              ? 'Google Cloud TTS tidak mendukung suara Jawa mandiri (jv-ID); gunakan Azure Speech.'
              : 'Google Cloud TTS API Key belum dikonfigurasi.'
          );
        }
        continue;
      }
    }
    if (provider === 'azure') {
      if (!cfg.azure_speech_key) {
        if (params.forceProvider) {
          throw new Error('Azure Speech Key belum dikonfigurasi.');
        }
        continue;
      }
    }

    // 1. Cek cache dulu (hemat kuota!) — tetap layani audio cache alami meski provider sedang cooldown!
    //    Pertahankan format kunci awal agar rekaman Gemini yang sudah berhasil tetap terpakai.
    const cacheVoiceText =
      provider === 'gemini'
        ? `${voice === 'wanita' ? cfg.gemini_voice_wanita : cfg.gemini_voice_pria}|${cleanText}`
        : cleanText;
    if (!params.refresh) {
      const cached = await readCachedAudio(provider, lang, voice, cacheVoiceText);
      if (cached) {
        recordProviderSuccess(provider, true);
        return {
          buffer: cached,
          provider,
          nativeVoice: provider !== 'fallback-translate',
          cacheHit: true,
          contentType: detectAudioMime(cached),
        };
      }
    }

    // 2. Bila tidak ada di cache dan provider sedang cooldown (limit/auth), lewati sintesis baru
    if (!params.forceProvider && provider !== 'fallback-translate' && isProviderCoolingDown(provider)) {
      continue;
    }

    // 3. Sintesis baru
    try {
      let buffer: Buffer;
      if (provider === 'gemini') {
        buffer = await synthesizeGemini(cleanText, lang, voice, cfg);
      } else if (provider === 'google-cloud') {
        buffer = await synthesizeGoogleCloud(cleanText, lang as 'id' | 'ar' | 'en', voice, cfg.google_api_key);
      } else if (provider === 'azure') {
        buffer = await synthesizeAzureSpeech(cleanText, lang, voice, cfg.azure_speech_key, cfg.azure_region);
      } else {
        buffer = await synthesizeTranslateFallback(cleanText, lang);
      }

      await writeCachedAudio(provider, lang, voice, cacheVoiceText, buffer);
      recordProviderSuccess(
        provider,
        false,
        provider === 'gemini'
          ? resolvedGeminiModel && resolvedGeminiModel.requested === (cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL)
            ? resolvedGeminiModel.actual
            : cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL
          : undefined
      );
      return {
        buffer,
        provider,
        nativeVoice: provider !== 'fallback-translate',
        cacheHit: false,
        contentType: detectAudioMime(buffer),
      };
    } catch (err: any) {
      console.warn(`[TTS Engine] Gagal via ${provider} (${lang}/${voice}):`, err?.message || err);
      if (params.forceProvider) {
        throw err;
      }
    }
  }

  throw new Error('Seluruh mesin TTS gagal menghasilkan audio.');
}
