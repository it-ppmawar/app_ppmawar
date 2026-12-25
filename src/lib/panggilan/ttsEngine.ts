import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import {
  AZURE_NEURAL_VOICES,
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
}

const CONFIG_CACHE_TTL_MS = 15_000;
const PROVIDER_COOLDOWN_MS = 15 * 60 * 1000; // 15 menit cooldown saat kuota/auth gagal
const FALLBACK_MEM_TTL_MS = 60 * 60 * 1000;  // 1 jam hanya di RAM untuk fallback agar cepat upgrade
const MAX_MEM_ENTRIES = 200;
const DISK_CACHE_ROOT = path.join(os.tmpdir(), 'ppmawar-tts-cache');

let cachedDbConfig: TtsEngineConfig | null = null;
let cachedDbConfigAt = 0;

const providerCooldownUntil = new Map<TtsProviderId, number>();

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
  providerCooldownUntil.clear();
}

function isProviderCoolingDown(provider: TtsProviderId): boolean {
  const until = providerCooldownUntil.get(provider);
  if (!until) return false;
  if (Date.now() >= until) {
    providerCooldownUntil.delete(provider);
    return false;
  }
  return true;
}

function markProviderCooldown(provider: TtsProviderId, status: number): void {
  if (status === 401 || status === 403 || status === 429) {
    providerCooldownUntil.set(provider, Date.now() + PROVIDER_COOLDOWN_MS);
    console.warn(`[TTS Engine] Provider ${provider} masuk cooldown 15 menit (HTTP ${status}).`);
  }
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
    google_api_key: process.env.GOOGLE_TTS_API_KEY?.trim() || cachedDbConfig.google_api_key || '',
    azure_speech_key: process.env.AZURE_SPEECH_KEY?.trim() || cachedDbConfig.azure_speech_key || '',
    azure_region:
      process.env.AZURE_SPEECH_REGION?.trim().toLowerCase() ||
      cachedDbConfig.azure_region ||
      'southeastasia',
    prioritas: cachedDbConfig.prioritas || 'google_first',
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
    const filePath = path.join(DISK_CACHE_ROOT, provider, `${key}.mp3`);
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
    await fs.writeFile(path.join(dir, `${key}.mp3`), buffer);
  } catch {
    // Non-fatal bila direktori temp tidak bisa ditulis
  }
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
      markProviderCooldown('google-cloud', res.status);
      const errText = await res.text().catch(() => '');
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
    markProviderCooldown('azure', res.status);
    const errText = await res.text().catch(() => '');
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
}): Promise<TtsSynthesisResult> {
  const cleanText = String(params.text || '').trim().replace(/\s+/g, ' ');
  const rawLang = String(params.lang || 'id').trim().toLowerCase();
  const lang: 'id' | 'ar' | 'jv' | 'en' =
    rawLang === 'ar' || rawLang === 'en' || rawLang === 'jv' ? rawLang : 'id';
  const voice = normalizeTtsVoice(params.voice);
  const cfg = await getEffectiveTtsConfig();

  const canUseGoogle = Boolean(cfg.google_api_key) && lang !== 'jv' && !isProviderCoolingDown('google-cloud');
  const canUseAzure = Boolean(cfg.azure_speech_key) && !isProviderCoolingDown('azure');

  let chain: TtsProviderId[];
  if (params.forceProvider) {
    chain = [params.forceProvider];
  } else if (cfg.prioritas === 'azure_first') {
    chain = ['azure', 'google-cloud', 'fallback-translate'];
  } else {
    chain = ['google-cloud', 'azure', 'fallback-translate'];
  }

  for (const provider of chain) {
    if (provider === 'google-cloud') {
      if (!params.forceProvider && !canUseGoogle) continue;
      if (params.forceProvider && (!cfg.google_api_key || lang === 'jv')) {
        throw new Error(
          lang === 'jv'
            ? 'Google Cloud TTS tidak mendukung suara Jawa mandiri (jv-ID); gunakan Azure Speech.'
            : 'Google Cloud TTS API Key belum dikonfigurasi.'
        );
      }
    }
    if (provider === 'azure') {
      if (!params.forceProvider && !canUseAzure) continue;
      if (params.forceProvider && !cfg.azure_speech_key) {
        throw new Error('Azure Speech Key belum dikonfigurasi.');
      }
    }

    // 1. Cek cache dulu (hemat kuota!)
    const cached = await readCachedAudio(provider, lang, voice, cleanText);
    if (cached) {
      return {
        buffer: cached,
        provider,
        nativeVoice: provider !== 'fallback-translate',
        cacheHit: true,
      };
    }

    // 2. Sintesis baru
    try {
      let buffer: Buffer;
      if (provider === 'google-cloud') {
        buffer = await synthesizeGoogleCloud(cleanText, lang as 'id' | 'ar' | 'en', voice, cfg.google_api_key);
      } else if (provider === 'azure') {
        buffer = await synthesizeAzureSpeech(cleanText, lang, voice, cfg.azure_speech_key, cfg.azure_region);
      } else {
        buffer = await synthesizeTranslateFallback(cleanText, lang);
      }

      await writeCachedAudio(provider, lang, voice, cleanText, buffer);
      return {
        buffer,
        provider,
        nativeVoice: provider !== 'fallback-translate',
        cacheHit: false,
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
