import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import {
  AZURE_NEURAL_VOICES,
  DEFAULT_ELEVENLABS_TTS_MODEL,
  DEFAULT_GEMINI_TTS_MODEL,
  DEFAULT_TTS_ENGINE_CONFIG,
  escapeXml,
  GEMINI_FREE_TTS_MODEL_POOL,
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
// Simpan permanen di dalam folder aplikasi (di-gitignore) agar bertahan saat VPS reboot & deploy.
const DISK_CACHE_ROOT =
  process.env.TTS_CACHE_DIR?.trim() || path.join(process.cwd(), '.ppmawar-tts-cache');
const LEGACY_TEMP_CACHE_ROOT = path.join(os.tmpdir(), 'ppmawar-tts-cache');
const TTS_USAGE_SETTING_KEY = 'tts_usage_stats';
const DISCOVERY_CACHE_TTL_MS = 60 * 60 * 1000;
const ELEVENLABS_QUOTA_TTL_MS = 60 * 1000;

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

interface ModelCooldownState {
  until: number;
  reason: CooldownReason;
  lastStatus: number | null;
  lastError: string | null;
}

interface ElevenLabsQuotaInfo {
  available: boolean;
  character_count: number;
  character_limit: number;
  remaining: number;
  next_reset_iso: string | null;
  tier: string | null;
  error?: string | null;
}

const providerHealthMap = new Map<TtsProviderId, ProviderHealth>();
const geminiModelCooldowns = new Map<string, ModelCooldownState>();
let discoveredGeminiModelsCache: { apiKeyPrefix: string; fetchedAt: number; models: string[] } | null = null;
let elevenlabsVoicesCache: { apiKeyPrefix: string; fetchedAt: number; pria: string; wanita: string } | null = null;
let elevenlabsQuotaCache: { apiKeyPrefix: string; fetchedAt: number; data: ElevenLabsQuotaInfo } | null = null;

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
  geminiModelCooldowns.clear();
  discoveredGeminiModelsCache = null;
  elevenlabsVoicesCache = null;
  elevenlabsQuotaCache = null;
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

function computeCooldownFromError(provider: TtsProviderId, status: number, rawErr: string): { ms: number; reason: CooldownReason } {
  if (status === 404) {
    return { ms: 6 * 60 * 60 * 1000, reason: 'other' };
  }
  if (status === 401 || status === 403) {
    return { ms: PROVIDER_COOLDOWN_MS, reason: 'auth' };
  }
  if (provider === 'gemini' && status === 429) {
    const isDaily = /per\s*day|daily|PerDay|requests_per_day/i.test(rawErr);
    if (isDaily) {
      return { ms: PROVIDER_COOLDOWN_MS, reason: 'daily_quota' };
    }
    const retryMatch = rawErr.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
    if (retryMatch) {
      const sec = Math.ceil(parseFloat(retryMatch[1]));
      return { ms: Math.min(Math.max(sec, 15), 180) * 1000, reason: 'minute_quota' };
    }
    return { ms: GEMINI_RPM_COOLDOWN_MS, reason: 'minute_quota' };
  }
  return { ms: PROVIDER_COOLDOWN_MS, reason: status === 429 ? 'daily_quota' : 'other' };
}

function markProviderCooldown(provider: TtsProviderId, status: number, errText?: string): void {
  const rawErr = String(errText || '');
  recordProviderError(provider, status, rawErr);

  if (status === 401 || status === 403 || status === 429) {
    const h = getOrCreateHealth(provider);
    const { ms, reason } = computeCooldownFromError(provider, status, rawErr);
    h.cooldownUntil = Date.now() + ms;
    h.cooldownReason = reason;
    console.warn(
      `[TTS Engine] Provider ${provider} masuk cooldown ${Math.round(ms / 1000)} detik (HTTP ${status}, ${reason}).`
    );
  }
}

async function countDiskCacheFiles(): Promise<number> {
  let total = 0;
  for (const sub of ['gemini', 'elevenlabs', 'google-cloud', 'azure']) {
    try {
      const entries = await fs.readdir(path.join(DISK_CACHE_ROOT, sub));
      total += entries.filter((f) => f.endsWith('.wav') || f.endsWith('.mp3')).length;
    } catch {
      // Folder belum dibuat
    }
  }
  return total;
}

async function fetchElevenLabsQuota(apiKey: string): Promise<ElevenLabsQuotaInfo | null> {
  if (!apiKey) return null;
  const prefix = apiKey.slice(0, 12);
  if (
    elevenlabsQuotaCache &&
    elevenlabsQuotaCache.apiKeyPrefix === prefix &&
    Date.now() - elevenlabsQuotaCache.fetchedAt < ELEVENLABS_QUOTA_TTL_MS
  ) {
    return elevenlabsQuotaCache.data;
  }

  try {
    const res = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
      headers: { 'xi-api-key': apiKey },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const data: ElevenLabsQuotaInfo = {
        available: false,
        character_count: 0,
        character_limit: 0,
        remaining: 0,
        next_reset_iso: null,
        tier: null,
        error: `HTTP ${res.status}: ${errText.replace(/\s+/g, ' ').trim().slice(0, 140)}`,
      };
      elevenlabsQuotaCache = { apiKeyPrefix: prefix, fetchedAt: Date.now(), data };
      return data;
    }
    const json = (await res.json()) as {
      character_count?: number;
      character_limit?: number;
      next_character_count_reset_unix?: number;
      tier?: string;
    };
    const count = Number(json.character_count) || 0;
    const limit = Number(json.character_limit) || 0;
    const data: ElevenLabsQuotaInfo = {
      available: true,
      character_count: count,
      character_limit: limit,
      remaining: Math.max(0, limit - count),
      next_reset_iso: json.next_character_count_reset_unix
        ? new Date(json.next_character_count_reset_unix * 1000).toISOString()
        : null,
      tier: json.tier || null,
    };
    elevenlabsQuotaCache = { apiKeyPrefix: prefix, fetchedAt: Date.now(), data };
    return data;
  } catch (err: any) {
    return {
      available: false,
      character_count: 0,
      character_limit: 0,
      remaining: 0,
      next_reset_iso: null,
      tier: null,
      error: err?.message || 'Gagal membaca kuota ElevenLabs',
    };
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

  const poolNames = Array.from(
    new Set([
      cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL,
      ...GEMINI_FREE_TTS_MODEL_POOL,
      ...(discoveredGeminiModelsCache?.models || []),
    ])
  ).filter((m) => !/pro/i.test(m) || m === (cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL));

  const geminiModelPool = poolNames.map((model) => {
    const mc = geminiModelCooldowns.get(model);
    const cooling = Boolean(mc && mc.until > now);
    return {
      model,
      cooling_down: cooling,
      cooldown_reason: cooling ? mc?.reason || 'other' : null,
      cooldown_remaining_sec: cooling && mc ? Math.ceil((mc.until - now) / 1000) : 0,
      last_status: mc?.lastStatus ?? null,
    };
  });

  const [diskCacheFiles, elevenlabsQuota] = await Promise.all([
    countDiskCacheFiles(),
    cfg.elevenlabs_api_key ? fetchElevenLabsQuota(cfg.elevenlabs_api_key) : Promise.resolve(null),
  ]);

  return {
    prioritas: cfg.prioritas,
    configured: {
      gemini: Boolean(cfg.gemini_api_key),
      elevenlabs: Boolean(cfg.elevenlabs_api_key),
      google_cloud: Boolean(cfg.google_api_key),
      azure: Boolean(cfg.azure_speech_key),
    },
    gemini_model_requested: cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL,
    gemini_model_active:
      resolvedGeminiModel && resolvedGeminiModel.requested === (cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL)
        ? resolvedGeminiModel.actual
        : usageStats.active_model || cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL,
    gemini_model_pool: geminiModelPool,
    gemini_voice_pria: cfg.gemini_voice_pria,
    gemini_voice_wanita: cfg.gemini_voice_wanita,
    elevenlabs_model: cfg.elevenlabs_model || DEFAULT_ELEVENLABS_TTS_MODEL,
    elevenlabs_quota: elevenlabsQuota,
    usage: {
      ...usageStats,
      gemini_rpm_last_60s: geminiCallTimestamps.length,
    },
    health: {
      gemini: formatHealth('gemini'),
      elevenlabs: formatHealth('elevenlabs'),
      'google-cloud': formatHealth('google-cloud'),
      azure: formatHealth('azure'),
    },
    mem_cache_entries: memCache.size,
    disk_cache_files: diskCacheFiles,
    cache_dir_persistent: DISK_CACHE_ROOT !== LEGACY_TEMP_CACHE_ROOT,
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
    elevenlabs_api_key:
      process.env.ELEVENLABS_API_KEY?.trim() ||
      cachedDbConfig.elevenlabs_api_key ||
      '',
    elevenlabs_voice_pria: cachedDbConfig.elevenlabs_voice_pria || '',
    elevenlabs_voice_wanita: cachedDbConfig.elevenlabs_voice_wanita || '',
    elevenlabs_model:
      process.env.ELEVENLABS_TTS_MODEL?.trim() ||
      cachedDbConfig.elevenlabs_model ||
      DEFAULT_ELEVENLABS_TTS_MODEL,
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

  const ext = cacheFileExt(provider);
  try {
    const filePath = path.join(DISK_CACHE_ROOT, provider, `${key}.${ext}`);
    const buf = await fs.readFile(filePath);
    if (buf.length > 512) {
      setMemCache(key, { buffer: buf, provider, nativeVoice: true, expiresAt: 0 });
      return buf;
    }
  } catch {
    // Cek lokasi lama (/tmp) dan migrasikan otomatis ke folder permanen bila ditemukan
  }

  if (DISK_CACHE_ROOT !== LEGACY_TEMP_CACHE_ROOT) {
    try {
      const legacyPath = path.join(LEGACY_TEMP_CACHE_ROOT, provider, `${key}.${ext}`);
      const buf = await fs.readFile(legacyPath);
      if (buf.length > 512) {
        setMemCache(key, { buffer: buf, provider, nativeVoice: true, expiresAt: 0 });
        const targetDir = path.join(DISK_CACHE_ROOT, provider);
        fs.mkdir(targetDir, { recursive: true })
          .then(() => fs.writeFile(path.join(targetDir, `${key}.${ext}`), buf))
          .catch(() => {});
        return buf;
      }
    } catch {
      // Miss
    }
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

/** Ambil daftar model TTS non-Pro yang tersedia di akun Google AI Studio (di-cache 1 jam). */
async function listAvailableGeminiTtsModels(apiKey: string): Promise<string[]> {
  const prefix = apiKey.slice(0, 12);
  if (
    discoveredGeminiModelsCache &&
    discoveredGeminiModelsCache.apiKeyPrefix === prefix &&
    Date.now() - discoveredGeminiModelsCache.fetchedAt < DISCOVERY_CACHE_TTL_MS
  ) {
    return discoveredGeminiModelsCache.models;
  }

  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
      {
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
    };
    const models = (json.models || [])
      .filter(
        (m) =>
          m.name &&
          /tts/i.test(m.name) &&
          !/pro/i.test(m.name) &&
          (m.supportedGenerationMethods || []).includes('generateContent')
      )
      .map((m) => String(m.name).replace(/^models\//, ''));
    discoveredGeminiModelsCache = { apiKeyPrefix: prefix, fetchedAt: Date.now(), models };
    return models;
  } catch {
    return [];
  }
}

async function buildGeminiModelCandidates(apiKey: string, requestedModel: string): Promise<string[]> {
  const discovered = await listAvailableGeminiTtsModels(apiKey);
  const combined = Array.from(
    new Set([requestedModel, ...GEMINI_FREE_TTS_MODEL_POOL, ...discovered])
  );
  // Jika Google melaporkan daftar model aktif, utamakan model yang benar-benar ada (+ requestedModel)
  const filtered =
    discovered.length > 0
      ? combined.filter((m) => m === requestedModel || discovered.includes(m))
      : combined;
  return filtered.length > 0 ? filtered : [requestedModel];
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
): Promise<{ buffer: Buffer; modelUsed: string }> {
  const apiKey = cfg.gemini_api_key;
  const voiceName = voice === 'wanita' ? cfg.gemini_voice_wanita : cfg.gemini_voice_pria;
  const requestedModel = cfg.gemini_model || DEFAULT_GEMINI_TTS_MODEL;
  const candidates = await buildGeminiModelCandidates(apiKey, requestedModel);
  const now = Date.now();

  const langHint =
    lang === 'ar'
      ? 'in fluent Arabic'
      : lang === 'jv'
        ? 'in natural Javanese (Indonesian accent)'
        : lang === 'en'
          ? 'in natural English'
          : 'in natural Indonesian (Bahasa Indonesia)';

  const chunks = splitTtsTextIntoChunks(text, 1500);
  let lastStatus = 429;
  let lastErrText = 'Semua model gratis Gemini TTS sedang cooldown/limit.';
  let triedAnyModel = false;

  for (const model of candidates) {
    const mc = geminiModelCooldowns.get(model);
    if (mc && mc.until > now) {
      continue;
    }
    triedAnyModel = true;

    const pcmParts: Buffer[] = [];
    let sampleRate = 24000;
    let modelFailed = false;
    let shouldTryNextModel = false;

    for (const chunk of chunks) {
      const styledPrompt = `Read the following announcement aloud ${langHint}, with a clear, calm, warm and natural tone at a steady pace:\n\n${chunk}`;
      let result = await callGeminiTts(model, apiKey, styledPrompt, voiceName);

      // Sesekali model TTS gagal memproduksi audio / menolak instruksi gaya → ulangi dengan teks murni
      if (
        (result.status === 200 && !result.pcm) ||
        (result.status === 400 && !(/model/i.test(result.errText || '') && /not found|not supported/i.test(result.errText || '')))
      ) {
        result = await callGeminiTts(model, apiKey, chunk, voiceName);
      }
      if (result.status === 500 || result.status === 503) {
        await new Promise((r) => setTimeout(r, 700));
        result = await callGeminiTts(model, apiKey, chunk, voiceName);
      }

      if (result.status !== 200 || !result.pcm) {
        lastStatus = result.status;
        lastErrText = String(result.errText || 'audio kosong');
        modelFailed = true;

        // Error auth (key salah/diblokir) berlaku untuk semua model → hentikan segera
        if (result.status === 401 || result.status === 403) {
          markProviderCooldown('gemini', result.status, lastErrText);
          throw new Error(`Gemini TTS HTTP ${result.status}: ${lastErrText.slice(0, 220)}`);
        }

        // Model 429 (limit harian/RPM) atau 404 (tidak ada) → cooldown model ini saja & lanjut ke model gratis lain!
        if (
          result.status === 429 ||
          result.status === 404 ||
          (result.status === 400 && /not found|not supported|model/i.test(lastErrText))
        ) {
          const { ms, reason } = computeCooldownFromError('gemini', result.status === 400 ? 404 : result.status, lastErrText);
          geminiModelCooldowns.set(model, {
            until: Date.now() + ms,
            reason,
            lastStatus: result.status,
            lastError: lastErrText.replace(/\s+/g, ' ').trim().slice(0, 200),
          });
          recordProviderError('gemini', result.status, `[${model}] ${lastErrText}`);
          console.warn(
            `[TTS Engine] Model Gemini "${model}" gagal (HTTP ${result.status}, ${reason}), mencoba model gratis berikutnya.`
          );
          shouldTryNextModel = true;
          break;
        }

        recordProviderError('gemini', result.status, `[${model}] ${lastErrText}`);
        shouldTryNextModel = true;
        break;
      }

      sampleRate = result.sampleRate || sampleRate;
      pcmParts.push(result.pcm);
    }

    if (!modelFailed && pcmParts.length > 0) {
      const wav = pcmToWav(Buffer.concat(pcmParts), sampleRate);
      if (wav.length > 1024) {
        geminiModelCooldowns.delete(model);
        resolvedGeminiModel = { requested: requestedModel, actual: model };
        usageStats.active_model = model;
        return { buffer: wav, modelUsed: model };
      }
      lastStatus = 200;
      lastErrText = 'Gemini TTS mengembalikan audio kosong';
    } else if (!shouldTryNextModel) {
      break;
    }
  }

  // Semua model gratis di pool sedang cooldown/limit → baru tandai provider gemini cooldown
  if (triedAnyModel) {
    markProviderCooldown('gemini', lastStatus, lastErrText);
  }
  throw new Error(`Gemini TTS HTTP ${lastStatus}: ${lastErrText.slice(0, 220)}`);
}

// ==================== ElevenLabs TTS (gratis 10.000 kredit/bln, tanpa kartu) ====================

async function resolveElevenLabsVoiceId(
  apiKey: string,
  voice: TtsVoiceGender,
  cfg: TtsEngineConfig
): Promise<string> {
  const configured = voice === 'wanita' ? cfg.elevenlabs_voice_wanita : cfg.elevenlabs_voice_pria;
  if (configured) return configured;

  const prefix = apiKey.slice(0, 12);
  if (
    elevenlabsVoicesCache &&
    elevenlabsVoicesCache.apiKeyPrefix === prefix &&
    Date.now() - elevenlabsVoicesCache.fetchedAt < DISCOVERY_CACHE_TTL_MS
  ) {
    const cachedId = voice === 'wanita' ? elevenlabsVoicesCache.wanita : elevenlabsVoicesCache.pria;
    if (cachedId) return cachedId;
  }

  try {
    const res = await fetch('https://api.elevenlabs.io/v1/voices', {
      headers: { 'xi-api-key': apiKey },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        voices?: { voice_id?: string; name?: string; labels?: { gender?: string; accent?: string; language?: string } }[];
      };
      const voices = (json.voices || []).filter((v) => v.voice_id);
      const isMale = (v: any) => String(v.labels?.gender || '').toLowerCase() === 'male';
      const isFemale = (v: any) => String(v.labels?.gender || '').toLowerCase() === 'female';
      const isId = (v: any) => /indones/i.test(`${v.labels?.accent || ''} ${v.labels?.language || ''} ${v.name || ''}`);

      const maleId =
        voices.find((v) => isId(v) && isMale(v))?.voice_id ||
        voices.find((v) => isMale(v) && /adam|antoni|brian|daniel|josh|charlie|eric/i.test(v.name || ''))?.voice_id ||
        voices.find((v) => isMale(v))?.voice_id ||
        voices[0]?.voice_id ||
        'pNInz6obpgDQGcFmaJgB';

      const femaleId =
        voices.find((v) => isId(v) && isFemale(v))?.voice_id ||
        voices.find((v) => isFemale(v) && /sarah|rachel|bella|jessica|matilda|alice|lily/i.test(v.name || ''))?.voice_id ||
        voices.find((v) => isFemale(v))?.voice_id ||
        voices[0]?.voice_id ||
        'EXAVITQu4vr4xnSDxMaL';

      elevenlabsVoicesCache = {
        apiKeyPrefix: prefix,
        fetchedAt: Date.now(),
        pria: maleId,
        wanita: femaleId,
      };
      return voice === 'wanita' ? femaleId : maleId;
    }
  } catch {
    // Gunakan ID bawaan populer bila /v1/voices tidak dapat dibaca (mis. key tanpa voices_read)
  }

  return voice === 'wanita' ? 'EXAVITQu4vr4xnSDxMaL' : 'pNInz6obpgDQGcFmaJgB';
}

export interface ElevenLabsUsableVoice {
  voice_id: string;
  name: string;
  gender: 'pria' | 'wanita' | 'lainnya';
  accent: string;
  category: string;
  language: string;
  is_indonesian: boolean;
}

/** Ambil daftar suara ElevenLabs yang benar-benar bisa dipakai API akun ini (premade + My Voices / Voice Design). */
export async function listElevenLabsUsableVoices(): Promise<{ voices: ElevenLabsUsableVoice[]; error?: string }> {
  const cfg = await getEffectiveTtsConfig();
  const apiKey = cfg.elevenlabs_api_key;
  if (!apiKey) {
    return { voices: [], error: 'ElevenLabs API Key belum dikonfigurasi/disimpan.' };
  }

  try {
    const res = await fetch('https://api.elevenlabs.io/v1/voices', {
      headers: { 'xi-api-key': apiKey },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        voices: [],
        error: `ElevenLabs HTTP ${res.status}: ${errText.replace(/\s+/g, ' ').trim().slice(0, 160)}`,
      };
    }
    const json = (await res.json()) as {
      voices?: {
        voice_id?: string;
        name?: string;
        category?: string;
        description?: string;
        labels?: { gender?: string; accent?: string; language?: string; description?: string };
      }[];
    };

    const voices: ElevenLabsUsableVoice[] = (json.voices || [])
      .filter((v) => v.voice_id && v.name)
      .map((v) => {
        const gRaw = String(v.labels?.gender || '').toLowerCase();
        const gender: 'pria' | 'wanita' | 'lainnya' =
          gRaw === 'male' ? 'pria' : gRaw === 'female' ? 'wanita' : 'lainnya';
        const accent = String(v.labels?.accent || '').trim();
        const language = String(v.labels?.language || '').trim();
        const category = String(v.category || '').trim();
        const haystack = `${v.name || ''} ${accent} ${language} ${v.labels?.description || ''} ${v.description || ''}`;
        const isIndonesian = /indones|\bid\b|bahasa|jawa|javanese/i.test(haystack);
        return {
          voice_id: String(v.voice_id),
          name: String(v.name),
          gender,
          accent,
          category,
          language,
          is_indonesian: isIndonesian,
        };
      });

    // Utamakan suara Indonesia & buatan sendiri (generated/cloned/designed), lalu urutkan nama
    voices.sort((a, b) => {
      if (a.is_indonesian !== b.is_indonesian) return a.is_indonesian ? -1 : 1;
      const aCustom = a.category && a.category !== 'premade' ? 1 : 0;
      const bCustom = b.category && b.category !== 'premade' ? 1 : 0;
      if (aCustom !== bCustom) return bCustom - aCustom;
      return a.name.localeCompare(b.name);
    });

    return { voices };
  } catch (err: any) {
    return { voices: [], error: err?.message || 'Gagal memuat daftar suara ElevenLabs.' };
  }
}

async function synthesizeElevenLabs(
  text: string,
  lang: 'id' | 'ar' | 'jv' | 'en',
  voice: TtsVoiceGender,
  cfg: TtsEngineConfig
): Promise<Buffer> {
  const apiKey = cfg.elevenlabs_api_key;
  const modelId = cfg.elevenlabs_model || DEFAULT_ELEVENLABS_TTS_MODEL;
  const voiceId = await resolveElevenLabsVoiceId(apiKey, voice, cfg);
  const chunks = splitTtsTextIntoChunks(text, 1200);
  const buffers: Buffer[] = [];
  // ElevenLabs Flash v2.5 mendukung language_code untuk mengunci pelafalan Indonesia/Arab/Inggris
  // (teks Jawa memakai language_code "id" agar tidak terbaca dengan logat Inggris).
  const languageCode = lang === 'ar' ? 'ar' : lang === 'en' ? 'en' : 'id';
  const supportsLanguageCode = /flash|turbo/i.test(modelId);

  const postChunk = async (chunk: string, includeLangCode: boolean) => {
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`;
    const payload: Record<string, any> = {
      text: chunk,
      model_id: modelId,
      voice_settings: {
        stability: 0.5,
        similarity_boost: 0.75,
      },
    };
    if (includeLangCode) {
      payload.language_code = languageCode;
    }
    return fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
  };

  for (const chunk of chunks) {
    let res = await postChunk(chunk, supportsLanguageCode);
    if (!res.ok && res.status === 400 && supportsLanguageCode) {
      const errPreview = await res.text().catch(() => '');
      if (/language/i.test(errPreview)) {
        res = await postChunk(chunk, false);
      } else {
        throw new Error(`ElevenLabs HTTP 400: ${errPreview.replace(/\s+/g, ' ').trim().slice(0, 200)}`);
      }
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const cleanErr = errText.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (res.status === 402 && /library voices|free users/i.test(cleanErr)) {
        throw new Error(
          'Voice Library komunitas diblokir ElevenLabs pada paket gratis (HTTP 402). Pilih suara bawaan sistem atau suara hasil Voice Design dari dropdown.'
        );
      }
      markProviderCooldown('elevenlabs', res.status, cleanErr);
      throw new Error(`ElevenLabs HTTP ${res.status}: ${cleanErr}`);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length <= 512) {
      throw new Error('ElevenLabs mengembalikan audio kosong');
    }
    buffers.push(buf);
  }

  // Segarkan cache kuota di panggilan status berikutnya
  elevenlabsQuotaCache = null;
  return Buffer.concat(buffers);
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
  } else if (cfg.prioritas === 'elevenlabs_first') {
    chain = ['elevenlabs', 'gemini', 'google-cloud', 'azure', 'fallback-translate'];
  } else if (cfg.prioritas === 'azure_first') {
    chain = ['azure', 'gemini', 'elevenlabs', 'google-cloud', 'fallback-translate'];
  } else if (cfg.prioritas === 'google_first') {
    chain = ['google-cloud', 'gemini', 'elevenlabs', 'azure', 'fallback-translate'];
  } else {
    chain = ['gemini', 'elevenlabs', 'google-cloud', 'azure', 'fallback-translate'];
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
    if (provider === 'elevenlabs') {
      if (!cfg.elevenlabs_api_key) {
        if (params.forceProvider) {
          throw new Error('ElevenLabs API Key belum dikonfigurasi.');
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
        : provider === 'elevenlabs'
          ? `el2|${cfg.elevenlabs_model || DEFAULT_ELEVENLABS_TTS_MODEL}|${(voice === 'wanita' ? cfg.elevenlabs_voice_wanita : cfg.elevenlabs_voice_pria) || 'auto'}|${cleanText}`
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
      let geminiModelUsed: string | undefined;
      if (provider === 'gemini') {
        const res = await synthesizeGemini(cleanText, lang, voice, cfg);
        buffer = res.buffer;
        geminiModelUsed = res.modelUsed;
      } else if (provider === 'elevenlabs') {
        buffer = await synthesizeElevenLabs(cleanText, lang, voice, cfg);
      } else if (provider === 'google-cloud') {
        buffer = await synthesizeGoogleCloud(cleanText, lang as 'id' | 'ar' | 'en', voice, cfg.google_api_key);
      } else if (provider === 'azure') {
        buffer = await synthesizeAzureSpeech(cleanText, lang, voice, cfg.azure_speech_key, cfg.azure_region);
      } else {
        buffer = await synthesizeTranslateFallback(cleanText, lang);
      }

      await writeCachedAudio(provider, lang, voice, cacheVoiceText, buffer);
      recordProviderSuccess(provider, false, geminiModelUsed);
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
