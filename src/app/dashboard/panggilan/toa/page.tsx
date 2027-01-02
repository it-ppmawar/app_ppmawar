'use client';

import { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Volume2, Wifi, WifiOff, CheckCircle2, Megaphone, Settings,
  VolumeX, Play, Mic2, Layers, RefreshCw, AlertCircle, Radio,
  ChevronUp, ChevronDown, X, Sparkles, ArrowLeft, Zap, Home,
  Bell, BellRing, Lock, Unlock, Smartphone, Headphones,
} from 'lucide-react';
import {
  checkPushNotificationStatus,
  enablePushNotificationWithPrompt,
  syncPushSubscriptionToServer,
} from '@/lib/push/syncPushSubscription';
import {
  getSamplePreviewValues,
  renderPanggilanTemplate,
} from '@/lib/panggilan/formatTemplate';
import {
  connectTtsVoiceNode,
  NadaBelId,
  playBellChimeWeb,
  parseTtsSegments,
  sanitizeNadaBel,
  TtsSegment,
} from '@/lib/panggilan/bellChimes';

interface Panggilan {
  id: number;
  santri_nama: string;
  santri_nama_panggilan?: string;
  nama_kamar?: string;
  nama_asrama?: string;
  teks_panggilan: string;
  tujuan?: string;
  pengulangan?: number;
  bahasa?: string;          // 'id' | 'ar' | 'jv' | 'en'
  segmen_tts?: string | TtsSegment[] | null;
  jenis_suara?: string;     // 'pria' | 'wanita' | 'auto'
  tipe_panggilan?: string;  // 'santri' | 'pengumuman' | 'bell_rutin' | 'bell_auto'
  nada_bel?: string;
  mode_suara?: string;      // 'bell_and_tts' | 'bell_only' | 'tts_only'
  rutin_key?: string;
  volume?: number | string;
  rate?: number | string;
  status?: string;
}

const LS_VOICE_KEY = 'toa_voice_preset';
const LS_WAKE_LOCK_KEY = 'toa_keep_awake';
const LS_CHIME_KEY = 'toa_ring_chime';
const LS_BG_KEEP_ALIVE_KEY = 'toa_bg_keep_alive';

// ─── Silent Keep-Alive WAV Generator (Agar MediaSession & Bluetooth Aktif di Background) ───
function createSilentKeepAliveWavUrl(): string {
  const sampleRate = 8000;
  const numSamples = sampleRate * 2; // 2 detik loop
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // PCM format
  view.setUint16(22, 1, true);  // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);  // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  // Dither ±1 (-90 dBFS) agar tidak dianggap sunyi mutlak oleh Chromium/Bluetooth namun tak terdengar telinga
  for (let i = 0; i < numSamples; i++) {
    view.setInt16(44 + i * 2, i % 2 === 0 ? 1 : -1, true);
  }

  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

// ─── AudioContext Singleton ──────────────────────────────────────────────────
function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!(window as any).__toa_audio_ctx) {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      (window as any).__toa_audio_ctx = new AudioCtx();
    }
  }
  const ctx: AudioContext = (window as any).__toa_audio_ctx;
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx || null;
}

// ─── Nada Bel Konfirmasi Lembut Saat Sesi TOA Aktif ──────────────────────────
async function playSessionReadyChime(volume: number = 0.6): Promise<void> {
  const ctx = getAudioContext();
  if (!ctx || volume <= 0) return;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') return;

    const notes = [523.25, 783.99]; // C5 -> G5 singkat & lembut
    const startTime = ctx.currentTime + 0.03;
    const gainLevel = Math.min(Math.max(volume * 0.22, 0.04), 0.3);

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = startTime + idx * 0.16;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(gainLevel, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.38);
    });
  } catch (_) {}
}

// ─── Nada Bel / Chime Peringatan Panggilan ────────────────────────────────────
async function playAttentionChime(volume: number = 1.0): Promise<void> {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') return;

    // 3 nada bel merdu (D5 - F#5 - A5) seperti pengumuman masjid/pesantren
    const notes = [587.33, 739.99, 880.0];
    const startTime = ctx.currentTime + 0.04;
    const gainLevel = Math.min(Math.max(volume * 0.35, 0.05), 0.45);

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = startTime + idx * 0.22;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(gainLevel, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.48);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.5);
    });

    await new Promise((r) => setTimeout(r, 950));
  } catch (_) {}
}

// ─── Universal Male Voice TTS Player ──────────────────────────────────────────
async function prefetchTtsBuffer(
  text: string,
  lang: string = 'id',
  jenisSuara: string = 'pria'
): Promise<{ buffer: ArrayBuffer | null; nativeVoice: boolean; filtered: boolean }> {
  const isArabic = /[\u0600-\u06FF]/.test(text);
  const targetLang = isArabic ? 'ar' : (lang === 'ar' || lang === 'en' || lang === 'jv') ? lang : 'id';
  const voiceParam = jenisSuara === 'wanita' ? 'wanita' : 'pria';
  try {
    const ttsUrl = `/api/tts?text=${encodeURIComponent(text)}&lang=${encodeURIComponent(targetLang)}&voice=${encodeURIComponent(voiceParam)}&_t=${Date.now()}`;
    const response = await fetch(ttsUrl, { cache: 'no-store' });
    if (!response.ok) {
      if (response.status === 400) {
        const errJson = await response.json().catch(() => null);
        if (errJson?.filtered) {
          console.warn('[playTTS] Ditolak oleh filter ucapan:', errJson.error);
          return { buffer: null, nativeVoice: false, filtered: true };
        }
      }
      return { buffer: null, nativeVoice: false, filtered: false };
    }
    const nativeVoice = response.headers.get('X-TTS-Voice-Native') === '1';
    return { buffer: await response.arrayBuffer(), nativeVoice, filtered: false };
  } catch {
    return { buffer: null, nativeVoice: false, filtered: false };
  }
}

async function playTTS(
  text: string,
  lang: string = 'id',
  jenisSuara: string = 'pria', // Default: Suara Pria Murni
  volume: number = 1.0,
  rate: number = 0.88,
  prefetchedBuffer?: ArrayBuffer | null,
  prefetchedNativeVoice?: boolean
): Promise<void> {
  const isArabic = /[\u0600-\u06FF]/.test(text);
  const targetLang = isArabic ? 'ar' : (lang === 'ar' || lang === 'en' || lang === 'jv') ? lang : 'id';
  const voiceParam = jenisSuara === 'wanita' ? 'wanita' : 'pria';

  // 1. Primary Engine: Server-side TTS Proxy via Web Audio API (+ HTMLAudioElement background fallback)
  try {
    let arrayBuffer: ArrayBuffer;
    let isNativeVoice = Boolean(prefetchedNativeVoice);
    if (prefetchedBuffer) {
      arrayBuffer = prefetchedBuffer.slice(0);
    } else {
      const ttsUrl = `/api/tts?text=${encodeURIComponent(text)}&lang=${encodeURIComponent(targetLang)}&voice=${encodeURIComponent(voiceParam)}&_t=${Date.now()}`;
      const response = await fetch(ttsUrl, { cache: 'no-store' });
      if (!response.ok) {
        if (response.status === 400) {
          const errJson = await response.json().catch(() => null);
          if (errJson?.filtered) {
            console.warn('[playTTS] Ditolak oleh filter ucapan:', errJson.error);
            return;
          }
        }
        throw new Error(`HTTP ${response.status}`);
      }
      isNativeVoice = response.headers.get('X-TTS-Voice-Native') === '1';
      arrayBuffer = await response.arrayBuffer();
    }

    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (ctx.state === 'running') {
        try {
          const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
          const source = ctx.createBufferSource();
          source.buffer = audioBuffer;
          source.playbackRate.value = Math.max(0.5, Math.min(rate, 1.5));

          // Suara native (Google Cloud / Azure) diputar murni tanpa detune; fallback pria memakai tuning hangat
          connectTtsVoiceNode(ctx, source, ctx.destination, volume, voiceParam, isNativeVoice);

          return new Promise((resolve) => {
            source.onended = () => resolve();
            source.start(0);
          });
        } catch (decodeErr) {
          console.warn('[playTTS] AudioContext decode failed, trying HTMLAudioElement:', decodeErr);
        }
      }
    }

    // Fallback ramah latar belakang: putar MP3 lewat HTMLAudioElement yang sudah di-unlock saat mulai sesi
    const blobUrl = URL.createObjectURL(new Blob([arrayBuffer], { type: new TextDecoder().decode(new Uint8Array(arrayBuffer, 0, Math.min(4, arrayBuffer.byteLength))) === 'RIFF' ? 'audio/wav' : 'audio/mpeg' }));
    const ttsAudio: HTMLAudioElement = (window as any).__toa_tts_audio || new Audio();
    (window as any).__toa_tts_audio = ttsAudio;
    ttsAudio.pause();
    ttsAudio.src = blobUrl;
    ttsAudio.volume = Math.min(Math.max(volume, 0), 1);
    ttsAudio.playbackRate = Math.max(0.5, Math.min(rate, 1.5));

    return await new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        ttsAudio.onended = null;
        ttsAudio.onerror = null;
        URL.revokeObjectURL(blobUrl);
      };
      const done = () => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve();
        }
      };
      ttsAudio.onended = done;
      ttsAudio.onerror = () => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error('HTMLAudioElement playback failed'));
        }
      };
      ttsAudio.play().catch((err) => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err);
        }
      });
    });
  } catch (err) {
    console.warn('[playTTS] Proxy failed, falling back to WebSpeech:', err);

    // 2. Fallback Engine: Web Speech API (Pilih Voice Pack Pria Murni)
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return resolve();
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();

      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = targetLang === 'ar' ? 'ar-SA' : targetLang === 'en' ? 'en-US' : targetLang === 'jv' ? 'jv-ID' : 'id-ID';
      utter.rate = rate;
      utter.volume = volume;
      utter.pitch = (jenisSuara === 'wanita') ? 1.15 : 0.85;

      const voices = window.speechSynthesis.getVoices();
      const maleKw = ['andika', 'male', 'man', 'laki', 'idm', 'wavenet-b', 'wavenet-d', 'standard-b', 'standard-d'];
      const femaleKw = ['female', 'woman', 'perempuan', 'wanita', 'wavenet-a', 'wavenet-c', 'wavenet-e', 'wavenet-f', 'standard-a', 'standard-c', 'standard-e', 'standard-f', 'zira', 'yuna', 'kyoko'];
      const candidates = voices.filter(v => v.lang.toLowerCase().startsWith(targetLang));
      if (candidates.length > 0) {
        if (jenisSuara === 'wanita') {
          const femaleVoice = candidates.find(v => femaleKw.some(kw => v.name.toLowerCase().includes(kw)));
          if (femaleVoice) utter.voice = femaleVoice;
        } else {
          const maleVoice = candidates.find(v => maleKw.some(kw => v.name.toLowerCase().includes(kw)));
          if (maleVoice) utter.voice = maleVoice;
        }
      }

      let finished = false;
      const done = () => { if (!finished) { finished = true; resolve(); } };
      utter.onend = done;
      utter.onerror = done;
      window.speechSynthesis.speak(utter);
      setTimeout(done, 20000);
    });
  }
}

// ─── Audio Queue Manager dengan Deduplikasi Presisi ───────────────────────────
class AudioQueue {
  private queue: Panggilan[] = [];
  private processedIds = new Set<number>();
  private playing = false;
  private onStart?: (p: Panggilan) => void;
  private onEnd?: (p: Panggilan) => void;
  private onQueueChange?: (count: number) => void;

  constructor(cbs: { onStart: (p: Panggilan) => void; onEnd: (p: Panggilan) => void; onQueueChange: (count: number) => void }) {
    this.onStart = cbs.onStart; this.onEnd = cbs.onEnd; this.onQueueChange = cbs.onQueueChange;
  }

  push(p: Panggilan) {
    // Cegah duplikasi panggilan yang sama diputar berulang kali
    if (p.id !== -1 && this.processedIds.has(p.id)) {
      console.log(`[AudioQueue] Ignored duplicate call id=${p.id}`);
      return;
    }

    if (p.id !== -1) {
      this.processedIds.add(p.id);
      // Bersihkan cache lama jika sudah terlalu banyak (> 100 items)
      if (this.processedIds.size > 100) {
        const oldestId = Array.from(this.processedIds)[0];
        this.processedIds.delete(oldestId);
      }
    }

    this.queue.push(p);
    this.onQueueChange?.(this.queue.length);
    if (!this.playing) this.processNext();
  }

  get count() { return this.queue.length; }
  get isPlaying() { return this.playing; }

  private async processNext() {
    if (this.queue.length === 0) { this.playing = false; return; }
    this.playing = true;
    const p = this.queue.shift()!;
    this.onQueueChange?.(this.queue.length);
    this.onStart?.(p);
    try { await this.playItem(p); } catch (e) { console.warn('[AudioQueue]', e); }
    this.onEnd?.(p);
    await new Promise(r => setTimeout(r, 1200));
    this.processNext();
  }

  private async playItem(p: Panggilan): Promise<void> {
    const repeat = Math.max(1, Math.min(p.pengulangan ?? 1, 5));
    const reqBahasa = p.bahasa || 'id';
    const reqJenis  = p.jenis_suara || 'pria'; // Selalu sinkron dari sender (Pria Murni)

    const parsedVol = p.volume !== undefined && p.volume !== null ? Number(p.volume) : NaN;
    const parsedRate = p.rate !== undefined && p.rate !== null ? Number(p.rate) : NaN;
    const vol  = Number.isFinite(parsedVol) && parsedVol >= 0 ? parsedVol : ((window as any).__toa_volume ?? 1.0);
    const rate = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : ((window as any).__toa_rate ?? 0.88);
    const useChime = (window as any).__toa_chime !== false;

    const isBell = Boolean(p.tipe_panggilan && p.tipe_panggilan.startsWith('bell'));
    const modeSuara = p.mode_suara || 'bell_and_tts';
    const rawNada: NadaBelId = sanitizeNadaBel(p.nada_bel || 'chime_default');
    const teksBersih = String(p.teks_panggilan || '').trim();

    if (modeSuara === 'bell_only') {
      if (vol > 0) {
        const bellNada: NadaBelId = rawNada === 'tanpa_bel' ? 'chime_default' : rawNada;
        await playBellChimeWeb(bellNada, vol, getAudioContext());
      }
      return;
    }

    const segments = parseTtsSegments(p.segmen_tts);
    if (modeSuara !== 'tts_only' && rawNada !== 'tanpa_bel' && (isBell || useChime) && vol > 0) {
      // Prefetch berurutan saat lonceng berbunyi agar multi-bahasa tidak memicu batas RPM gratis Gemini (HTTP 429)
      const prefetchPromise = segments.length > 1
        ? (async () => {
            const list: Array<{ buffer: ArrayBuffer | null; nativeVoice: boolean; filtered: boolean }> = [];
            for (const seg of segments) {
              list.push(await prefetchTtsBuffer(seg.teks, seg.bahasa, reqJenis));
            }
            return list;
          })()
        : null;
      await playBellChimeWeb(rawNada, vol, getAudioContext());
      if (segments.length === 0 && !teksBersih) return;
      const prefetched = prefetchPromise ? await prefetchPromise : null;

      for (let i = 0; i < repeat; i++) {
        if (segments.length > 1 && prefetched) {
          for (let sIdx = 0; sIdx < segments.length; sIdx++) {
            const seg = segments[sIdx];
            const pf = prefetched[sIdx];
            if (pf?.filtered) continue;
            await playTTS(seg.teks, seg.bahasa, reqJenis, vol, rate, pf?.buffer ?? null, pf?.nativeVoice ?? false);
            if (sIdx < segments.length - 1) {
              await new Promise(r => setTimeout(r, 60));
            }
          }
        } else {
          const single = segments[0];
          await playTTS(single ? single.teks : teksBersih, single ? single.bahasa : reqBahasa, reqJenis, vol, rate);
        }
        if (i < repeat - 1) {
          await new Promise(r => setTimeout(r, 700));
        }
      }
      return;
    }

    if (segments.length === 0 && !teksBersih) return;
    let prefetched: Array<{ buffer: ArrayBuffer | null; nativeVoice: boolean; filtered: boolean }> | null = null;
    if (segments.length > 1) {
      prefetched = [];
      for (const seg of segments) {
        prefetched.push(await prefetchTtsBuffer(seg.teks, seg.bahasa, reqJenis));
      }
    }

    for (let i = 0; i < repeat; i++) {
      if (segments.length > 1 && prefetched) {
        for (let sIdx = 0; sIdx < segments.length; sIdx++) {
          const seg = segments[sIdx];
          const pf = prefetched[sIdx];
          if (pf?.filtered) continue;
          await playTTS(seg.teks, seg.bahasa, reqJenis, vol, rate, pf?.buffer ?? null, pf?.nativeVoice ?? false);
          if (sIdx < segments.length - 1) {
            await new Promise(r => setTimeout(r, 60));
          }
        }
      } else {
        const single = segments[0];
        await playTTS(single ? single.teks : teksBersih, single ? single.bahasa : reqBahasa, reqJenis, vol, rate);
      }
      if (i < repeat - 1) {
        await new Promise(r => setTimeout(r, 700));
      }
    }
  }

  clear() {
    this.queue = [];
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.playing = false;
    this.onQueueChange?.(0);
  }
}

// ─── Main TOA Component ───────────────────────────────────────────────────────
function TOAContent() {
  const router       = useRouter();
  const searchParams = useSearchParams();
  const asramaParam  = searchParams.get('asrama') || '';
  const callIdParam  = searchParams.get('call_id') || '';
  const autoplayParam = searchParams.get('autoplay') === '1';

  const [asrama, setAsrama] = useState(asramaParam);
  const [lockedAsrama, setLockedAsrama] = useState<string | null>(null);

  // ── Push Notification & Wake Lock State (Agar panggilan diterima walau HP tidur) ──
  const [pushStatus, setPushStatus] = useState<{
    supported: boolean;
    permission: NotificationPermission | 'unsupported';
    subscribed: boolean;
    loading: boolean;
    message?: string;
  }>({ supported: true, permission: 'default', subscribed: false, loading: false });
  const [showSleepTips, setShowSleepTips] = useState(false);

  const [keepAwake, setKeepAwake] = useState<boolean>(() =>
    typeof window !== 'undefined' ? localStorage.getItem(LS_WAKE_LOCK_KEY) !== 'false' : true
  );
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = useRef<any>(null);

  const [ringChime, setRingChime] = useState<boolean>(() =>
    typeof window !== 'undefined' ? localStorage.getItem(LS_CHIME_KEY) !== 'false' : true
  );
  const [bgKeepAlive, setBgKeepAlive] = useState<boolean>(() =>
    typeof window !== 'undefined' ? localStorage.getItem(LS_BG_KEEP_ALIVE_KEY) !== 'false' : true
  );
  const [bgKeepAliveActive, setBgKeepAliveActive] = useState(false);
  const [bgKeepAliveError, setBgKeepAliveError] = useState('');
  const [incomingPreview, setIncomingPreview] = useState<{ nama: string; kamar?: string; tujuan?: string } | null>(null);

  // ── Auth & Role Check ─────────────────────────────────────────────────────
  const [authChecked, setAuthChecked] = useState(false);
  const [userRole, setUserRole]       = useState('');
  useEffect(() => {
    fetch('/api/auth/me').then(r => r.json()).then(d => {
      if (!d.success) { router.replace('/dashboard'); return; }
      const role: string = d.user?.role || '';
      const asrm: string = d.user?.asrama || '';
      const allowed = ['admin', 'staff', 'petugas_panggilan'].some(r => role.includes(r));
      if (!allowed) { router.replace('/dashboard'); return; }
      const isAdminOrStaff = role === 'admin' || role === 'staff';
      if (!isAdminOrStaff && asrm) {
        setAsrama(asrm);
        setLockedAsrama(asrm);
      } else if (asrm && !asramaParam) {
        setAsrama(asrm);
      }
      setUserRole(role);
      setAuthChecked(true);
    }).catch(() => router.replace('/dashboard'));
  }, [router, asramaParam]);

  const isPetugasOnly = userRole.includes('petugas_panggilan') && !['admin', 'staff'].some(r => userRole.includes(r));

  // ── GATING ────────────────────────────────────────────────────────────────
  const [sessionStarted, setSessionStarted] = useState(false);
  const pendingQueueRef = useRef<Panggilan[]>([]);

  const [connected,        setConnected]        = useState(false);
  const [reconnecting,     setReconnecting]     = useState(false);
  const [currentPanggilan, setCurrentPanggilan] = useState<Panggilan | null>(null);
  const [queueCount,       setQueueCount]       = useState(0);
  const [history,          setHistory]          = useState<Array<{ id: number; nama: string; waktu: string; asrama?: string }>>([]);
  const [muted,            setMuted]            = useState(false);
  const [showSettings,     setShowSettings]     = useState(false);
  const [showHistory,      setShowHistory]      = useState(false);
  const [connectionError,  setConnectionError]  = useState('');
  const [totalToday,       setTotalToday]       = useState(0);
  const [pendingCount,     setPendingCount]     = useState(0);

  // Format list untuk Tes Audio Sistem bergilir
  const [formatList, setFormatList] = useState<Array<{ nama: string; bahasa: string; jenis_suara: string; template: string }>>([]);
  const testIndexRef = useRef(0);

  // Daftar asrama dari petugas panggilan (untuk dropdown)
  const [asramaList, setAsramaList] = useState<string[]>([]);

  // Audio Settings
  const [volume, setVolume] = useState(1.0);
  const [rate,   setRate]   = useState(0.88);
  const [selectedVoice, setSelectedVoice] = useState(() =>
    typeof window !== 'undefined' ? localStorage.getItem(LS_VOICE_KEY) || '' : ''
  );

  const audioQueueRef       = useRef<AudioQueue | null>(null);
  const sseRef              = useRef<EventSource | null>(null);
  const reconnectTimerRef   = useRef<NodeJS.Timeout | null>(null);
  const retryCountRef       = useRef(0);
  const deviceIdRef         = useRef(`toa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  const heartbeatRef        = useRef<NodeJS.Timeout | null>(null);
  const mutedRef            = useRef(false);
  const ringChimeRef        = useRef(ringChime);
  const volumeRef           = useRef(volume);
  const sessionStartedRef   = useRef(false);
  const asramaRef           = useRef(asrama);
  const bgKeepAliveRef      = useRef(bgKeepAlive);
  const currentPanggilanRef = useRef<Panggilan | null>(null);
  const keepAliveAudioRef   = useRef<HTMLAudioElement | null>(null);
  const keepAliveUrlRef     = useRef<string | null>(null);
  const stoppingKeepAliveRef = useRef(false);
  const updateMediaSessionRef = useRef<(p: Panggilan | null) => void>(() => {});

  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => { ringChimeRef.current = ringChime; }, [ringChime]);
  useEffect(() => { volumeRef.current = volume; }, [volume]);
  useEffect(() => { sessionStartedRef.current = sessionStarted; }, [sessionStarted]);
  useEffect(() => { asramaRef.current = asrama; }, [asrama]);
  useEffect(() => {
    bgKeepAliveRef.current = bgKeepAlive;
    localStorage.setItem(LS_BG_KEEP_ALIVE_KEY, String(bgKeepAlive));
  }, [bgKeepAlive]);

  useEffect(() => {
    (window as any).__toa_volume = muted ? 0 : volume;
    (window as any).__toa_rate   = rate;
    (window as any).__toa_voice  = selectedVoice;
    (window as any).__toa_chime  = ringChime;
    localStorage.setItem(LS_VOICE_KEY, selectedVoice);
    localStorage.setItem(LS_CHIME_KEY, String(ringChime));
  }, [volume, rate, selectedVoice, muted, ringChime]);

  useEffect(() => {
    localStorage.setItem(LS_WAKE_LOCK_KEY, String(keepAwake));
  }, [keepAwake]);

  const updateMediaSession = useCallback((activeCall: Panggilan | null) => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const currentAsrama = asramaRef.current;
      const isPlayingCall = Boolean(activeCall);
      const isKeepAliveRunning = Boolean(keepAliveAudioRef.current && !keepAliveAudioRef.current.paused);

      if (!sessionStartedRef.current || (!isPlayingCall && !bgKeepAliveRef.current && !isKeepAliveRunning)) {
        navigator.mediaSession.playbackState = 'none';
        return;
      }

      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: activeCall
            ? `📢 ${activeCall.santri_nama}`
            : 'Siaga Latar Belakang TOA',
          artist: activeCall
            ? ([activeCall.nama_kamar, activeCall.nama_asrama].filter(Boolean).join(' · ') || 'Panggilan Santri PPMA')
            : (currentAsrama ? `Sistem TOA — ${currentAsrama}` : 'Sistem TOA — Semua Asrama'),
          album: 'PP Matholi\'ul Anwar · Audio & Bluetooth Aktif',
          artwork: [
            { src: '/icon-192-v2.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512-v2.png', sizes: '512x512', type: 'image/png' },
          ],
        });
      }

      navigator.mediaSession.playbackState =
        isPlayingCall || isKeepAliveRunning ? 'playing' : 'paused';
    } catch (_) {}
  }, []);

  useEffect(() => {
    updateMediaSessionRef.current = updateMediaSession;
  }, [updateMediaSession]);

  const stopBgKeepAlive = useCallback(() => {
    stoppingKeepAliveRef.current = true;
    const audio = keepAliveAudioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch (_) {}
    }
    setBgKeepAliveActive(false);
    updateMediaSessionRef.current(currentPanggilanRef.current);
    setTimeout(() => {
      stoppingKeepAliveRef.current = false;
    }, 50);
  }, []);

  const startBgKeepAlive = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      if (!keepAliveUrlRef.current) {
        keepAliveUrlRef.current = createSilentKeepAliveWavUrl();
      }

      let audio = keepAliveAudioRef.current;
      if (!audio) {
        audio = new Audio(keepAliveUrlRef.current);
        audio.loop = true;
        audio.preload = 'auto';
        audio.volume = 0.01;
        (audio as any).playsInline = true;

        audio.addEventListener('play', () => {
          setBgKeepAliveActive(true);
          setBgKeepAliveError('');
          updateMediaSessionRef.current(currentPanggilanRef.current);
        });
        audio.addEventListener('pause', () => {
          setBgKeepAliveActive(false);
          if (!stoppingKeepAliveRef.current) {
            updateMediaSessionRef.current(currentPanggilanRef.current);
          }
        });

        keepAliveAudioRef.current = audio;
      }

      stoppingKeepAliveRef.current = false;
      if (!audio.paused) {
        setBgKeepAliveActive(true);
        setBgKeepAliveError('');
        updateMediaSessionRef.current(currentPanggilanRef.current);
        return;
      }

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            setBgKeepAliveActive(true);
            setBgKeepAliveError('');
            updateMediaSessionRef.current(currentPanggilanRef.current);
          })
          .catch((err) => {
            if (err?.name === 'AbortError') return;
            setBgKeepAliveActive(false);
            setBgKeepAliveError('Browser menahan audio latar belakang. Ketuk tombol Siaga Latar Belakang untuk mengaktifkan.');
          });
      }

      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.setActionHandler('play', () => {
            setBgKeepAlive(true);
            bgKeepAliveRef.current = true;
            startBgKeepAlive();
          });
          navigator.mediaSession.setActionHandler('pause', () => {
            setBgKeepAlive(false);
            bgKeepAliveRef.current = false;
            stopBgKeepAlive();
          });
        } catch (_) {}
      }
    } catch (_) {
      setBgKeepAliveActive(false);
    }
  }, [stopBgKeepAlive]);

  const handleToggleBgKeepAlive = useCallback(() => {
    const next = !bgKeepAliveRef.current;
    setBgKeepAlive(next);
    bgKeepAliveRef.current = next;
    if (sessionStartedRef.current) {
      if (next) {
        getAudioContext()?.resume().catch(() => {});
        startBgKeepAlive();
      } else {
        stopBgKeepAlive();
      }
    }
  }, [startBgKeepAlive, stopBgKeepAlive]);

  useEffect(() => {
    return () => {
      const audio = keepAliveAudioRef.current;
      if (audio) {
        try {
          audio.pause();
          audio.src = '';
        } catch (_) {}
        keepAliveAudioRef.current = null;
      }
      const ttsAudio: HTMLAudioElement | undefined = (window as any).__toa_tts_audio;
      if (ttsAudio) {
        try {
          ttsAudio.pause();
          ttsAudio.src = '';
        } catch (_) {}
      }
      if (keepAliveUrlRef.current) {
        URL.revokeObjectURL(keepAliveUrlRef.current);
        keepAliveUrlRef.current = null;
      }
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = 'none';
        } catch (_) {}
      }
    };
  }, []);

  // Cek & sinkronkan Push Notification saat mount (agar tetap menerima panggilan meski HP terkunci/tertidur)
  const refreshPushStatus = useCallback(async () => {
    const st = await checkPushNotificationStatus();
    if (st.permission === 'granted') {
      const res = await syncPushSubscriptionToServer();
      const updated = await checkPushNotificationStatus();
      setPushStatus({
        supported: updated.supported,
        permission: updated.permission,
        subscribed: updated.subscribed || res.ok,
        loading: false,
        message: !updated.subscribed && !res.ok && res.reason === 'missing_vapid'
          ? 'Kunci VAPID server belum diset di .env.'
          : undefined,
      });
    } else {
      setPushStatus({
        supported: st.supported,
        permission: st.permission,
        subscribed: st.subscribed,
        loading: false,
      });
    }
  }, []);

  useEffect(() => {
    if (!authChecked) return;
    refreshPushStatus();
  }, [authChecked, refreshPushStatus]);

  const handleEnablePushAlarm = useCallback(async () => {
    setPushStatus((prev) => ({ ...prev, loading: true, message: undefined }));
    const result = await enablePushNotificationWithPrompt();
    const st = await checkPushNotificationStatus();
    setPushStatus({
      supported: st.supported,
      permission: result.permission,
      subscribed: result.ok || st.subscribed,
      loading: false,
      message: result.ok
        ? 'Notifikasi alarm layar mati aktif! Perangkat akan berdering/bergetar saat ada panggilan.'
        : result.reason,
    });
    if (result.ok && 'serviceWorker' in navigator) {
      try {
        navigator.vibrate?.([300, 120, 300]);
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification('🔔 Alarm Panggilan TOA Aktif', {
          body: 'Perangkat siap menerima notifikasi panggilan santri meski layar terkunci atau tertidur.',
          icon: '/icon-512-v2.png',
          badge: '/icon-192-v2.png',
          vibrate: [300, 120, 300],
          tag: 'toa_alarm_test',
          renotify: true,
        } as any);
      } catch (_) {}
    }
  }, []);

  // Fetch format list untuk tes audio bergilir
  useEffect(() => {
    fetch('/api/panggilan/format').then(r => r.json()).then(d => {
      if (d.success && d.data.length > 0) setFormatList(d.data);
    }).catch(() => {});
  }, []);

  // Fetch daftar asrama dari akun petugas_panggilan
  useEffect(() => {
    const defaultAsramas = ['Asrama A', 'Asrama B', 'Asrama C', 'Asrama D', 'Asrama E', 'Asrama F'];
    fetch('/api/users?role=petugas_panggilan').then(r => r.json()).then(d => {
      if (d.success && d.data && d.data.length > 0) {
        const asramas: string[] = [];
        d.data.forEach((u: any) => {
          let a = (u.asrama || u.nama_asrama || '').trim();
          if (!a && u.nama) {
            const match = u.nama.match(/Asrama\s+([A-Za-z0-9]+)/i);
            if (match) a = `Asrama ${match[1].toUpperCase()}`;
          }
          if (!a && u.username) {
            const match = u.username.match(/asrama_([a-z0-9]+)/i);
            if (match) a = `Asrama ${match[1].toUpperCase()}`;
          }
          if (a && !asramas.includes(a)) asramas.push(a);
        });
        setAsramaList(asramas.length > 0 ? asramas.sort() : defaultAsramas);
      } else {
        setAsramaList(defaultAsramas);
      }
    }).catch(() => {
      setAsramaList(defaultAsramas);
    });
  }, []);

  useEffect(() => {
    audioQueueRef.current = new AudioQueue({
      onStart: (p) => {
        currentPanggilanRef.current = p;
        setCurrentPanggilan(p);
        setIncomingPreview(null);
        updateMediaSessionRef.current(p);
        // Tutup notifikasi laci jika ada untuk panggilan ini agar tidak menumpuk
        try {
          if (p.id !== -1 && 'serviceWorker' in navigator) {
            const payload = {
              type: 'DISMISS_NOTIFICATION',
              tag: `panggilan_santri_${p.id}`,
            };
            navigator.serviceWorker.controller?.postMessage(payload);
            navigator.serviceWorker.ready
              .then((reg) => reg.active?.postMessage(payload))
              .catch(() => {});
          }
        } catch (_) {}
      },
      onEnd:   (p) => {
        currentPanggilanRef.current = null;
        setCurrentPanggilan(null);
        setTotalToday(prev => prev + 1);
        setHistory(prev => [
          { id: p.id, nama: p.santri_nama, waktu: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }), asrama: p.nama_asrama },
          ...prev.slice(0, 29),
        ]);
        updateMediaSessionRef.current(null);
        if (p.id !== -1) {
          fetch(`/api/panggilan/${p.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'selesai' }),
          }).catch(() => {});
        }
      },
      onQueueChange: (count) => setQueueCount(count),
    });

    const sendHeartbeat = () => {
      fetch('/api/panggilan/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_id: deviceIdRef.current, nama_asrama: asramaRef.current || asramaParam || null }),
      }).catch(() => {});
    };
    sendHeartbeat();
    heartbeatRef.current = setInterval(sendHeartbeat, 30_000);
    return () => { if (heartbeatRef.current) clearInterval(heartbeatRef.current); };
  }, []);

  const connectSSE = useCallback(() => {
    if (sseRef.current) { sseRef.current.close(); sseRef.current = null; }
    setReconnecting(retryCountRef.current > 0);
    setConnectionError('');

    const url = `/api/panggilan/stream?device_id=${deviceIdRef.current}${asrama ? `&asrama=${encodeURIComponent(asrama)}` : ''}`;
    const es  = new EventSource(url);
    sseRef.current = es;

    es.addEventListener('connected', () => {
      setConnected(true); setReconnecting(false); setConnectionError(''); retryCountRef.current = 0;
    });

    es.addEventListener('panggilan', (e) => {
      try {
        const p: Panggilan = JSON.parse((e as MessageEvent).data);
        if (!sessionStartedRef.current) {
          pendingQueueRef.current.push(p);
          setPendingCount(prev => prev + 1);
          return;
        }
        if (mutedRef.current) {
          setHistory(prev => [
            { id: p.id, nama: p.santri_nama, waktu: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) },
            ...prev.slice(0, 29),
          ]);
          if (p.id !== -1) {
            fetch(`/api/panggilan/${p.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'selesai' }) }).catch(() => {});
          }
          return;
        }
        audioQueueRef.current?.push(p);
      } catch (_) {}
    });

    es.onerror = () => {
      setConnected(false); es.close(); sseRef.current = null;
      retryCountRef.current++;
      const delay = Math.min(2000 * Math.pow(1.5, retryCountRef.current - 1), 30000);
      setConnectionError(`Koneksi terputus. Reconnect dalam ${Math.round(delay / 1000)}s...`);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = setTimeout(connectSSE, delay);
    };
  }, [asrama]);

  useEffect(() => {
    if (!sessionStarted || !authChecked) return;
    connectSSE();
    return () => {
      sseRef.current?.close();
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    };
  }, [sessionStarted, authChecked, asrama, connectSSE]);

  // ── Sinkronkan Siaga Latar Belakang & MediaSession saat setting/asrama berubah ──
  useEffect(() => {
    if (!sessionStarted) return;
    if (bgKeepAlive) {
      startBgKeepAlive();
    } else {
      stopBgKeepAlive();
    }
  }, [sessionStarted, bgKeepAlive, asrama, startBgKeepAlive, stopBgKeepAlive]);

  // ── Auto-Reconnect SSE & pulihkan jalur audio saat layar menyala / jaringan pulih ──
  useEffect(() => {
    if (!sessionStarted) return;

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        getAudioContext()?.resume().catch(() => {});
        if (bgKeepAliveRef.current && keepAliveAudioRef.current?.paused) {
          startBgKeepAlive();
        }
        if (!sseRef.current || sseRef.current.readyState !== EventSource.OPEN) {
          retryCountRef.current = 0;
          connectSSE();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
    };
  }, [sessionStarted, connectSSE, startBgKeepAlive]);

  // ── Screen Wake Lock (Opsional agar layar tetap menyala saat siaga) ──────────
  useEffect(() => {
    if (!sessionStarted || !keepAwake) {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
      return;
    }

    let cancelled = false;
    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          const lock = await (navigator as any).wakeLock.request('screen');
          if (cancelled) {
            lock.release().catch(() => {});
            return;
          }
          wakeLockRef.current = lock;
          setWakeLockActive(true);
          lock.addEventListener('release', () => {
            if (!cancelled) setWakeLockActive(false);
          });
        }
      } catch (_) {
        setWakeLockActive(false);
      }
    };

    requestWakeLock();

    const handleVisibilityWakeLock = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityWakeLock);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityWakeLock);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
    };
  }, [sessionStarted, keepAwake]);

  const handleStartSession = useCallback(() => {
    const ctx = getAudioContext();
    if (ctx) {
      const silent = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
      if (ringChimeRef.current && !mutedRef.current) {
        playSessionReadyChime(volumeRef.current);
      }
    }

    // Unlock elemen <audio> TTS agar tetap diizinkan Android Chrome saat diputar di background
    if (typeof window !== 'undefined') {
      try {
        if (!keepAliveUrlRef.current) {
          keepAliveUrlRef.current = createSilentKeepAliveWavUrl();
        }
        const ttsAudio: HTMLAudioElement = (window as any).__toa_tts_audio || new Audio();
        (window as any).__toa_tts_audio = ttsAudio;
        ttsAudio.src = keepAliveUrlRef.current;
        ttsAudio.volume = 0.01;
        ttsAudio.play().then(() => {
          ttsAudio.pause();
          ttsAudio.currentTime = 0;
        }).catch(() => {});
      } catch (_) {}
    }

    if ('speechSynthesis' in window) {
      window.speechSynthesis.resume();
      const warm = new SpeechSynthesisUtterance(' ');
      warm.volume = 0.001;
      window.speechSynthesis.speak(warm);
    }

    setSessionStarted(true);
    sessionStartedRef.current = true;
    setIncomingPreview(null);

    if (bgKeepAliveRef.current) {
      startBgKeepAlive();
    }

    setTimeout(() => {
      const pending = [...pendingQueueRef.current];
      pendingQueueRef.current = [];
      setPendingCount(0);
      pending.forEach(p => audioQueueRef.current?.push(p));
    }, 400);
  }, [startBgKeepAlive]);

  // ── Cek preview panggilan menunggu & dengarkan event Push dari Service Worker ──
  useEffect(() => {
    if (!authChecked) return;

    const loadPendingPreview = async () => {
      if (sessionStartedRef.current) return;
      try {
        const qUrl = `/api/panggilan?status=pending${asrama ? `&asrama=${encodeURIComponent(asrama)}` : ''}`;
        const res = await fetch(qUrl, { cache: 'no-store' });
        const d = await res.json();
        if (d.success && Array.isArray(d.data)) {
          setPendingCount((prev) => Math.max(prev, d.data.length));
          const target = callIdParam
            ? d.data.find((item: any) => String(item.id) === String(callIdParam)) || d.data[0]
            : d.data[0];
          if (target) {
            setIncomingPreview({
              nama: target.santri_nama,
              kamar: target.nama_kamar || undefined,
              tujuan: target.tujuan || undefined,
            });
          }
        }
      } catch (_) {}
    };

    loadPendingPreview();

    // Jika dibuka dari klik notifikasi (?autoplay=1), coba aktifkan sesi otomatis bila AudioContext diizinkan browser
    if (autoplayParam && !sessionStartedRef.current) {
      const ctx = getAudioContext();
      if (ctx) {
        ctx.resume().then(() => {
          if (ctx.state === 'running' && !sessionStartedRef.current) {
            handleStartSession();
          }
        }).catch(() => {});
      }
    }

    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'NEW_PANGGILAN_PUSH' || msg.type === 'OPEN_AND_PLAY_CALL') {
        if (msg.payload?.santriNama) {
          setIncomingPreview({
            nama: msg.payload.santriNama,
            kamar: msg.payload.namaKamar || undefined,
          });
        }
        if (msg.type === 'OPEN_AND_PLAY_CALL' && !sessionStartedRef.current) {
          const ctx = getAudioContext();
          if (ctx) {
            ctx.resume().then(() => {
              if (ctx.state === 'running') {
                handleStartSession();
              } else {
                loadPendingPreview();
              }
            }).catch(() => loadPendingPreview());
          } else {
            loadPendingPreview();
          }
          return;
        }
        if (sessionStartedRef.current) {
          getAudioContext()?.resume().catch(() => {});
          if (bgKeepAliveRef.current && keepAliveAudioRef.current?.paused) {
            startBgKeepAlive();
          }
          if (!sseRef.current || sseRef.current.readyState !== EventSource.OPEN) {
            retryCountRef.current = 0;
            connectSSE();
          }
        } else {
          loadPendingPreview();
        }
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
      return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    }
  }, [authChecked, asrama, callIdParam, autoplayParam, connectSSE, handleStartSession, startBgKeepAlive]);

  const handleTest = () => {
    getAudioContext();
    if (formatList.length > 0) {
      // Bergilir urut sesuai format list, loop balik ke awal jika sudah habis
      const idx = testIndexRef.current % formatList.length;
      const fmt = formatList[idx];
      testIndexRef.current = idx + 1;
      const sample = getSamplePreviewValues(fmt.bahasa);
      const preview = renderPanggilanTemplate({
        template: fmt.template || 'Sistem panggilan santri siap digunakan.',
        bahasa: fmt.bahasa || 'id',
        jenisSuara: fmt.jenis_suara || 'pria',
        nama: sample.nama,
        kamar: sample.kamar,
        asrama: sample.asrama,
        tujuan: sample.tujuan,
        pemanggil: sample.pemanggil,
        teks: sample.teks,
      });
      audioQueueRef.current?.push({
        id: -1, santri_nama: `Tes — ${fmt.nama}`,
        teks_panggilan: preview,
        pengulangan: 1,
        bahasa: fmt.bahasa || 'id',
        jenis_suara: fmt.jenis_suara || 'pria',
      });
    } else {
      // Fallback jika format belum dimuat
      audioQueueRef.current?.push({
        id: -1, santri_nama: 'Tes Sistem',
        teks_panggilan: 'Assalamualaikum warahmatullahi wabarakatuh. Sistem panggilan santri siap digunakan.',
        pengulangan: 1, bahasa: 'id', jenis_suara: 'pria',
      });
    }
  };

  const handleClearQueue = () => { audioQueueRef.current?.clear(); setCurrentPanggilan(null); };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center">
        <div className="w-10 h-10 border-2 border-orange-500/30 border-t-orange-500 rounded-full animate-spin" />
      </div>
    );
  }

  // ── GATE SCREEN ────────────────────────────────────────────────────────────
  if (!sessionStarted) {
    const isPushReady = pushStatus.permission === 'granted' && pushStatus.subscribed;
    return (
      <div className="min-h-screen bg-[#0a0f1e] text-white flex flex-col select-none">
        <div className="px-5 pt-4 pb-3 border-b border-white/10 bg-white/5 text-center">
          <h1 className="font-black text-base">Sistem TOA — PPMA</h1>
          <p className="text-[11px] text-gray-400 mt-0.5">{asrama ? `Asrama: ${asrama}` : 'Semua Asrama'}</p>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-8 text-center gap-6">
          <div className="relative">
            <div className="absolute inset-0 rounded-full bg-orange-500/10 animate-ping" style={{ animationDuration: '2.5s' }} />
            <div className="relative w-28 h-28 rounded-full bg-orange-500/10 border border-orange-500/30 flex items-center justify-center">
              <Megaphone size={44} className="text-orange-400" />
            </div>
          </div>

          {incomingPreview && (
            <div className="w-full max-w-sm px-4 py-3.5 rounded-2xl bg-gradient-to-r from-orange-500/20 to-amber-500/20 border border-orange-400/50 text-left space-y-1 animate-pulse">
              <div className="flex items-center gap-2 text-xs font-extrabold text-orange-300 uppercase tracking-wide">
                <BellRing size={14} className="text-orange-400 shrink-0" />
                <span>Panggilan Masuk Menunggu</span>
              </div>
              <p className="text-base font-black text-white">{incomingPreview.nama}</p>
              {(incomingPreview.kamar || incomingPreview.tujuan) && (
                <p className="text-xs text-amber-200/90">
                  {[incomingPreview.kamar, incomingPreview.tujuan ? `Menuju ${incomingPreview.tujuan}` : ''].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          )}

          <div className="space-y-2 max-w-xs">
            <h2 className="text-2xl font-black">Siap Memulai Sesi TOA</h2>
            <p className="text-gray-400 text-sm leading-relaxed">
              Ketuk tombol di bawah untuk mengaktifkan speaker dan mulai menerima panggilan. Ini diperlukan agar suara dapat berbunyi di perangkat Anda.
            </p>
            {pendingCount > 0 && (
              <div className="mt-2 flex items-center justify-center gap-1.5 text-amber-400 text-xs font-bold animate-pulse">
                <Layers size={13} />
                {pendingCount} panggilan menunggu untuk diputar
              </div>
            )}
          </div>

          <button
            onClick={handleStartSession}
            className="flex items-center gap-3 px-8 py-4 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-black text-lg rounded-2xl shadow-2xl shadow-orange-500/30 active:scale-95 transition-all"
          >
            <Zap size={22} />
            {incomingPreview ? 'Putar Panggilan & Mulai TOA' : 'Mulai Sesi TOA'}
          </button>

          {/* Kartu Status & Aktivasi Siaga Latar Belakang / Layar Mati */}
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/5 p-4 text-left space-y-3">
            {/* Toggle Siaga Latar Belakang (MediaSession + Audio Keep-Alive) */}
            <button
              type="button"
              onClick={handleToggleBgKeepAlive}
              className={`w-full px-3 py-2.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-2.5 ${
                bgKeepAlive
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-white/5 border-white/10 text-gray-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`p-1.5 rounded-lg shrink-0 ${bgKeepAlive ? 'bg-emerald-500/20 text-emerald-400' : 'bg-white/10 text-gray-400'}`}>
                  <Headphones size={15} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white">Siaga Latar Belakang</p>
                  <p className="text-[10px] text-gray-400 leading-snug">
                    {bgKeepAlive
                      ? 'Aktif saat pindah ke aplikasi lain/layar mati & menjaga Bluetooth tetap tersambung.'
                      : 'Nonaktif — TOA dapat terhenti bila membuka aplikasi lain.'}
                  </p>
                </div>
              </div>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                bgKeepAlive ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/10 text-gray-400'
              }`}>
                {bgKeepAlive ? 'ON' : 'OFF'}
              </span>
            </button>

            <div className="border-t border-white/10 pt-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className={`p-2 rounded-xl shrink-0 ${isPushReady ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400'}`}>
                  {isPushReady ? <BellRing size={16} /> : <Bell size={16} />}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white">Notifikasi Saat Layar Mati</p>
                  <p className="text-[11px] text-gray-400">
                    {isPushReady
                      ? 'Aktif — HP akan berdering/bergetar saat ada panggilan masuk meski tertidur.'
                      : 'Aktifkan agar panggilan tetap masuk meski HP terkunci atau aplikasi ditutup.'}
                  </p>
                </div>
              </div>
            </div>

            {!isPushReady ? (
              <button
                type="button"
                onClick={handleEnablePushAlarm}
                disabled={pushStatus.loading}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-60"
              >
                <BellRing size={14} />
                <span>{pushStatus.loading ? 'Mengaktifkan...' : 'Aktifkan Alarm Notifikasi HP'}</span>
              </button>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400">
                  <CheckCircle2 size={13} /> Siaga Layar Mati Aktif
                </span>
                <button
                  type="button"
                  onClick={() => setShowSleepTips(!showSleepTips)}
                  className="text-[11px] font-bold text-gray-400 hover:text-white underline"
                >
                  {showSleepTips ? 'Tutup Tips' : 'Tips Android'}
                </button>
              </div>
            )}

            {pushStatus.message && (
              <p className={`text-[11px] leading-relaxed ${isPushReady ? 'text-emerald-300' : 'text-amber-300'}`}>
                {pushStatus.message}
              </p>
            )}

            {showSleepTips && (
              <div className="p-3 rounded-xl bg-black/30 border border-white/10 text-[11px] text-gray-300 space-y-1.5 leading-relaxed">
                <p className="font-bold text-orange-300 flex items-center gap-1.5">
                  <Smartphone size={12} /> Agar TOA lancar di latar belakang Android:
                </p>
                <ol className="list-decimal pl-4 space-y-1 text-gray-400">
                  <li>Atur baterai <strong>Chrome/PpMawar</strong> ke <strong>Tidak dibatasi (Unrestricted)</strong> dan izinkan aktivitas latar belakang.</li>
                  <li>Buka <strong>Notifikasi Chrome/PpMawar</strong>, pilih nada dering yang lantang &amp; aktifkan pop-up layar kunci.</li>
                  <li>Setelah ketuk <strong>Mulai Sesi TOA</strong>, cukup tekan tombol Home atau pindah ke aplikasi lain (jangan di-<em>swipe</em> tutup dari Recent Apps).</li>
                </ol>
              </div>
            )}
          </div>

          {/* Sembunyikan tombol Kembali jika akun petugas_panggilan */}
          {!isPetugasOnly && (
            <Link href="/dashboard/panggilan"
              className="flex items-center gap-1.5 text-gray-500 hover:text-gray-300 text-xs transition-colors">
              <ArrowLeft size={13} /> Kembali ke Panggilan Santri
            </Link>
          )}
        </div>
      </div>
    );
  }

  // ── MAIN TOA UI ────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#0a0f1e] text-white flex flex-col select-none overflow-hidden">

      {/* ─── Header ───────────────────────────────────────────────────── */}
      <div className="border-b border-white/10 backdrop-blur-sm bg-white/5">
        {/* Baris 1: Kiri (Kembali + Lonceng) · Tengah (Judul & Subtitle) · Kanan (Badge Online + Pengaturan) */}
        <div className="px-4 sm:px-5 pt-3.5 pb-2 grid grid-cols-[auto_1fr_auto] sm:grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="justify-self-start flex items-center gap-1.5">
            {/* Hanya tampilkan tombol Kembali untuk admin/staff */}
            {!isPetugasOnly ? (
              <Link
                href="/dashboard/panggilan"
                title="Kembali ke Panggilan Santri"
                className="h-8 px-2 sm:px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-gray-300 border border-white/10 inline-flex items-center justify-center gap-1 text-xs font-bold leading-none transition-colors"
              >
                <ArrowLeft size={14} />
                <span className="hidden sm:inline">Kembali</span>
              </Link>
            ) : (
              <Link
                href="/dashboard"
                title="Kembali ke Dashboard"
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-gray-300 border border-white/10 inline-flex items-center justify-center text-xs font-bold transition-colors"
              >
                <Home size={14} />
              </Link>
            )}
            <button
              onClick={() => {
                if (pushStatus.permission === 'granted' && pushStatus.subscribed) {
                  setShowSettings((s) => !s);
                } else {
                  handleEnablePushAlarm();
                }
              }}
              title={pushStatus.permission === 'granted' && pushStatus.subscribed ? 'Notifikasi Alarm Layar Mati Aktif' : 'Aktifkan Notifikasi Alarm Saat HP Tidur'}
              className={`w-8 h-8 rounded-xl border inline-flex items-center justify-center transition-colors ${
                pushStatus.permission === 'granted' && pushStatus.subscribed
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                  : 'bg-amber-500/20 text-amber-300 border-amber-500/40 animate-pulse'
              }`}
            >
              {pushStatus.permission === 'granted' && pushStatus.subscribed ? <BellRing size={14} /> : <Bell size={14} />}
            </button>
          </div>

          <div className="text-center min-w-0">
            <h1 className="font-black text-[15px] sm:text-base leading-tight truncate">Sistem TOA — PPMA</h1>
            <div className="text-[11px] text-gray-400 font-medium mt-0.5 truncate">
              {asrama ? `Asrama: ${asrama}` : 'Semua Asrama'} &nbsp;·&nbsp; {totalToday} panggilan hari ini
            </div>
          </div>

          <div className="justify-self-end flex items-center gap-1.5">
            {/* Badge status koneksi — ikon saja di HP, ikon + teks di PC, seukuran tombol Pengaturan */}
            <div
              title={connected ? 'Online — Terhubung ke server' : reconnecting ? 'Reconnecting — Menghubungkan ulang...' : 'Offline — Terputus dari server'}
              aria-label={connected ? 'Online' : reconnecting ? 'Reconnecting' : 'Offline'}
              className={`w-8 sm:w-auto h-8 px-0 sm:px-3 rounded-xl border inline-flex items-center justify-center gap-1.5 text-xs font-bold leading-none whitespace-nowrap ${
                connected ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                : reconnecting ? 'bg-amber-500/20 text-amber-400 border-amber-500/30 animate-pulse'
                : 'bg-red-500/20 text-red-400 border-red-500/30'
              }`}
            >
              {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
              <span className="hidden sm:inline">
                {connected ? 'Online' : reconnecting ? 'Reconnecting...' : 'Offline'}
              </span>
            </div>
            <button
              onClick={() => setShowSettings(!showSettings)}
              title="Pengaturan Audio & TOA"
              className={`w-8 h-8 rounded-xl border inline-flex items-center justify-center transition-colors ${
                showSettings
                  ? 'bg-orange-500/20 text-orange-400 border-orange-500/30'
                  : 'bg-white/10 text-gray-300 border-white/10 hover:bg-white/15'
              }`}
            >
              <Settings size={14} />
            </button>
          </div>
        </div>

        {/* Baris 2: Kiri (Radio + Siaga Latar Belakang) · Tengah (Badge Antrian tanpa ikon) · Kanan (Lock + Volume) */}
        <div className="px-4 sm:px-5 pb-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="justify-self-start flex items-center gap-1.5">
            <div
              title={connected ? 'Terhubung ke server' : reconnecting ? 'Menghubungkan ulang...' : 'Terputus dari server'}
              className={`w-8 h-8 rounded-xl border inline-flex items-center justify-center ${
                connected
                  ? 'bg-emerald-500/20 border-emerald-500/30'
                  : 'bg-red-500/20 border-red-500/30'
              }`}
            >
              <Radio size={14} className={connected ? 'text-emerald-400' : 'text-red-400'} />
            </div>
            <button
              onClick={handleToggleBgKeepAlive}
              title={
                bgKeepAlive && bgKeepAliveActive
                  ? 'Siaga Latar Belakang Aktif (tetap jalan saat buka app lain / layar mati & jaga Bluetooth)'
                  : bgKeepAlive
                  ? 'Ketuk untuk aktifkan Siaga Latar Belakang'
                  : 'Siaga Latar Belakang Nonaktif'
              }
              className={`w-8 h-8 rounded-xl border inline-flex items-center justify-center transition-colors ${
                bgKeepAlive && bgKeepAliveActive
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                  : bgKeepAlive
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 animate-pulse'
                  : 'bg-white/10 text-gray-400 border-white/10 hover:bg-white/15'
              }`}
            >
              <Headphones size={14} />
            </button>
          </div>

          <div className="justify-self-center flex justify-center">
            {queueCount > 0 ? (
              <div className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[11px] font-bold bg-orange-500/20 text-orange-400 border border-orange-500/20 animate-pulse whitespace-nowrap">
                {queueCount} antrian
              </div>
            ) : (
              <div className="hidden sm:flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] text-gray-600 border border-white/5 whitespace-nowrap">
                {connected ? '✓ Siap' : '—'}
              </div>
            )}
          </div>

          <div className="justify-self-end flex items-center gap-1.5">
            <button
              onClick={() => setKeepAwake((v) => !v)}
              title={keepAwake ? 'Mode Anti-Tidur Aktif (Layar tetap menyala)' : 'Mode Anti-Tidur Nonaktif (Izinkan layar redup/tidur)'}
              className={`w-8 h-8 rounded-xl border inline-flex items-center justify-center transition-colors ${
                keepAwake && wakeLockActive
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                  : keepAwake
                  ? 'bg-orange-500/20 text-orange-400 border-orange-500/30'
                  : 'bg-white/10 text-gray-400 border-white/10 hover:bg-white/15'
              }`}
            >
              {keepAwake ? <Lock size={14} /> : <Unlock size={14} />}
            </button>
            <button
              onClick={() => setMuted(!muted)}
              title={muted ? 'Aktifkan audio' : 'Matikan audio'}
              className={`w-8 h-8 rounded-xl border inline-flex items-center justify-center transition-colors ${
                muted
                  ? 'bg-red-500/20 text-red-400 border-red-500/30'
                  : 'bg-white/10 text-gray-300 border-white/10 hover:bg-white/15'
              }`}
            >
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
          </div>
        </div>
      </div>

      {/* ─── Action Bar: Tes Audio & Reconnect (Presisi Ukuran Sama & Rata Tengah) ─── */}
      <div className="px-5 py-2.5 bg-white/5 border-b border-white/10 grid grid-cols-2 gap-2.5 max-w-sm mx-auto w-full">
        <button
          onClick={handleTest}
          className="flex items-center justify-center gap-2 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-bold rounded-xl text-xs shadow-lg shadow-orange-500/20 active:scale-95 transition-all text-center"
        >
          <Play size={14} /> Tes Audio Sistem
        </button>
        <button
          onClick={connectSSE}
          className="flex items-center justify-center gap-2 py-2.5 bg-white/10 hover:bg-white/20 text-gray-300 font-bold rounded-xl text-xs border border-white/10 active:scale-95 transition-all text-center"
        >
          <RefreshCw size={14} /> Reconnect
        </button>
      </div>

      {connectionError && (
        <div className="px-5 py-2.5 bg-amber-500/10 border-b border-amber-500/20 flex items-center gap-2 text-amber-400 text-xs">
          <AlertCircle size={13} className="shrink-0" />
          <span>{connectionError}</span>
          <button onClick={connectSSE} className="ml-auto flex items-center gap-1 font-bold hover:text-amber-300">
            <RefreshCw size={11} /> Reconnect
          </button>
        </div>
      )}

      {/* ─── Settings Panel (Tombol Bersihkan Antrian Rata Tengah) ─── */}
      {showSettings && (
        <div className="bg-gray-900/90 border-b border-white/10 px-5 py-4 space-y-4 backdrop-blur-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-gray-200 flex items-center gap-2"><Sparkles size={14} className="text-orange-400"/> Pengaturan Audio</h3>
            <button onClick={() => setShowSettings(false)} className="text-gray-500 hover:text-gray-300"><X size={16}/></button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] text-gray-400 mb-1 block font-bold uppercase tracking-wide">Filter Asrama</label>
              {lockedAsrama ? (
                <div className="w-full px-3 py-2 rounded-lg bg-gray-800 border border-orange-500/40 text-sm text-orange-400 font-bold text-center">
                  {lockedAsrama}
                </div>
              ) : (
                <div className="relative">
                  <select
                    value={asrama}
                    onChange={e => setAsrama(e.target.value)}
                    className="w-full px-3 py-2 pr-9 rounded-lg bg-gray-800 border border-gray-700 text-sm text-white focus:outline-none focus:ring-1 focus:ring-orange-500 appearance-none cursor-pointer"
                  >
                    <option value="">Semua Asrama (Umum)</option>
                    {asramaList.map(a => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                  <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-gray-400">
                    <ChevronDown size={14} />
                  </div>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <label className="text-[11px] text-gray-400 mb-1 block font-bold uppercase tracking-wide">Mode Siaga &amp; Alarm</label>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleToggleBgKeepAlive}
                  className={`w-full px-3 py-2 rounded-lg border text-xs font-bold flex items-center justify-between transition-colors ${
                    bgKeepAlive && bgKeepAliveActive
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : bgKeepAlive
                      ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                      : 'bg-gray-800 border-gray-700 text-gray-300'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Headphones size={13} />
                    Siaga Latar Belakang (Background &amp; Bluetooth)
                  </span>
                  <span>{bgKeepAlive ? (bgKeepAliveActive ? 'AKTIF' : 'SIAP') : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setKeepAwake((v) => !v)}
                  className={`w-full px-3 py-2 rounded-lg border text-xs font-bold flex items-center justify-between transition-colors ${
                    keepAwake
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-gray-800 border-gray-700 text-gray-300'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {keepAwake ? <Lock size={13} /> : <Unlock size={13} />}
                    Cegah Layar Tidur (Anti-Sleep)
                  </span>
                  <span>{keepAwake ? (wakeLockActive ? 'AKTIF' : 'ON') : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRingChime((v) => !v)}
                  className={`w-full px-3 py-2 rounded-lg border text-xs font-bold flex items-center justify-between transition-colors ${
                    ringChime
                      ? 'bg-orange-500/15 border-orange-500/30 text-orange-300'
                      : 'bg-gray-800 border-gray-700 text-gray-300'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <BellRing size={13} />
                    Bel Dering Sebelum Pengumuman
                  </span>
                  <span>{ringChime ? 'ON' : 'OFF'}</span>
                </button>
              </div>
              {bgKeepAliveError && (
                <p className="text-[11px] text-amber-300 leading-snug">{bgKeepAliveError}</p>
              )}
            </div>
            <div className="sm:col-span-2 space-y-2">
              <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-200 text-xs">
                <p className="leading-relaxed">
                  <Headphones size={13} className="inline mr-1.5 -mt-0.5 text-emerald-400" />
                  <strong>Siaga Latar Belakang:</strong> Menjaga koneksi server dan jalur audio Bluetooth tetap hidup via <em>MediaSession</em> saat Anda membuka aplikasi lain atau mengunci layar (selama aplikasi tidak di-<em>swipe</em> tutup paksa, dan baterai Chrome/PpMawar diset <em>Tidak dibatasi</em>).
                </p>
              </div>
              <div className="px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <p className="font-bold text-gray-200 flex items-center gap-1.5">
                    <BellRing size={13} className={pushStatus.permission === 'granted' && pushStatus.subscribed ? 'text-emerald-400' : 'text-amber-400'} />
                    Push Alarm Saat HP Tertidur / Ditutup: {pushStatus.permission === 'granted' && pushStatus.subscribed ? 'Aktif' : 'Belum Aktif'}
                  </p>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Mengirim notifikasi getar &amp; nada dering sistem ke HP meski browser sedang ditutup atau layar terkunci.
                  </p>
                </div>
                {!(pushStatus.permission === 'granted' && pushStatus.subscribed) && (
                  <button
                    type="button"
                    onClick={handleEnablePushAlarm}
                    disabled={pushStatus.loading}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0"
                  >
                    {pushStatus.loading ? 'Mengaktifkan...' : 'Aktifkan Sekarang'}
                  </button>
                )}
              </div>
              <div className="px-3.5 py-2.5 rounded-xl bg-orange-500/10 border border-orange-500/20 text-orange-300 text-xs">
                <p className="leading-relaxed">
                  <Sparkles size={14} className="inline mr-1.5 -mt-0.5 text-orange-400" />
                  <strong>Sinkron Otomatis:</strong> Volume, kecepatan, dan cengkok pengisi suara (Indonesia, Arab Fasih, Jawa, Inggris) 100% diatur dan disesuaikan dari perangkat pengirim panggilan.
                </p>
              </div>
            </div>
          </div>

          {/* Tombol Bersihkan Antrian: RATA TENGAH (Foto 2) */}
          {(queueCount > 0 || currentPanggilan) && (
            <div className="flex justify-center pt-2">
              <button onClick={handleClearQueue}
                className="flex items-center justify-center gap-2 px-6 py-2.5 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-xl text-xs font-bold border border-red-500/30 active:scale-95 transition-all shadow-sm">
                <X size={14} /> Bersihkan Antrian
              </button>
            </div>
          )}
        </div>
      )}

      {/* ─── Main Content ─────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center relative">
        {currentPanggilan ? (
          <div className="w-full max-w-lg space-y-6 animate-[fadeIn_0.3s_ease]">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-orange-500/10 border border-orange-500/30 text-orange-400 text-xs font-bold uppercase tracking-widest animate-pulse">
              <span className="w-2 h-2 rounded-full bg-orange-400 animate-ping" /> Dibacakan
            </div>
            <div className="bg-gradient-to-br from-gray-900 to-gray-800 rounded-3xl p-8 border border-orange-500/20 shadow-2xl shadow-orange-500/10 relative overflow-hidden">
              <div className="absolute -top-10 left-1/2 -translate-x-1/2 w-40 h-40 bg-orange-500/10 rounded-full blur-2xl" />
              <div className="relative z-10">
                <div className="flex items-center justify-center gap-1 mb-4">
                  {[0, 0.15, 0.3].map((d, i) => (
                    <span key={i} className="w-2 h-2 bg-orange-500 rounded-full animate-bounce" style={{ animationDelay: `${d}s` }} />
                  ))}
                </div>
                <h2 className="text-3xl sm:text-4xl font-black text-white tracking-tight mb-3">{currentPanggilan.santri_nama}</h2>
                {(currentPanggilan.nama_kamar || currentPanggilan.nama_asrama) && (
                  <p className="text-sm text-orange-400 font-semibold mb-4">
                    {[currentPanggilan.nama_kamar, currentPanggilan.nama_asrama].filter(Boolean).join(' · ')}
                  </p>
                )}
                <p className="text-sm text-gray-300 italic font-mono bg-black/30 p-4 rounded-xl border border-white/5 leading-relaxed" dir={currentPanggilan.bahasa === 'ar' ? 'rtl' : 'ltr'}>
                  "{currentPanggilan.teks_panggilan}"
                </p>
              </div>
            </div>
            {queueCount > 0 && (
              <p className="text-xs text-gray-400 flex items-center justify-center gap-1.5">
                <Layers size={13} className="text-orange-400" />
                <span className="text-orange-400 font-bold">{queueCount}</span> panggilan berikutnya
              </p>
            )}
          </div>
        ) : (
          <div className="max-w-md space-y-5">
            <div className="relative w-28 h-28 mx-auto flex items-center justify-center">
              <div className={`absolute inset-0 rounded-full ${connected ? 'bg-emerald-500/10 animate-ping' : 'bg-red-500/10'}`} style={{ animationDuration: '3s' }} />
              <div className={`relative w-20 h-20 rounded-full flex items-center justify-center border ${connected ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' : 'bg-red-500/10 border-red-500/30 text-red-400'}`}>
                <Megaphone size={36} />
              </div>
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-200">{connected ? 'Siap Menerima Panggilan' : 'Terputus dari Server'}</h2>
              <p className="text-gray-500 text-sm max-w-xs mx-auto mt-1">
                {connected ? `Sistem aktif${asrama ? ` untuk ${asrama}` : ''}. Menunggu panggilan.` : 'Periksa koneksi internet.'}
              </p>
              {connected && bgKeepAlive && (
                <div className="mt-2.5 flex justify-center">
                  {bgKeepAliveActive ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-300">
                      <Headphones size={12} /> Siaga Latar Belakang &amp; Bluetooth Aktif
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={startBgKeepAlive}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-[11px] font-bold text-amber-300 animate-pulse"
                    >
                      <Headphones size={12} /> Ketuk untuk Aktifkan Siaga Latar Belakang
                    </button>
                  )}
                </div>
              )}
            </div>
            {connected && (
              <div className="flex items-center justify-center gap-4 mt-4">
                <div className="text-center">
                  <div className="text-2xl font-black text-emerald-400">{totalToday}</div>
                  <div className="text-xs text-gray-500">Panggilan hari ini</div>
                </div>
                <div className="w-px h-8 bg-gray-700" />
                <div className="text-center">
                  <div className="text-2xl font-black text-orange-400">{queueCount}</div>
                  <div className="text-xs text-gray-500">Dalam antrian</div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ─── History Panel ────────────────────────────────────────────── */}
      <div className="border-t border-white/10 bg-black/30 backdrop-blur-sm">
        <button onClick={() => setShowHistory(!showHistory)}
          className="w-full px-5 py-2.5 flex items-center justify-between text-xs text-gray-400 hover:text-gray-200 transition-colors">
          <span className="flex items-center gap-2 font-bold"><Mic2 size={12} className="text-orange-400" /> Riwayat Panggilan ({history.length})</span>
          {showHistory ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
        {showHistory && history.length > 0 && (
          <div className="px-5 pb-4 space-y-2 max-h-48 overflow-y-auto">
            {history.map((h, idx) => (
              <div key={`${h.id}-${idx}`} className="flex items-center justify-between bg-gray-900/80 border border-white/10 px-4 py-2.5 rounded-xl">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                  <span className="text-xs font-semibold text-gray-200 truncate">{h.nama}</span>
                </div>
                <span className="text-[10px] text-gray-500 shrink-0 ml-2">{h.waktu}{h.asrama ? ` · ${h.asrama}` : ''}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <style jsx>{`
        @keyframes fadeIn { from { opacity: 0; transform: scale(0.97); } to { opacity: 1; transform: scale(1); } }
      `}</style>
    </div>
  );
}

export default function TOAPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center">
        <div className="w-16 h-16 rounded-full border-2 border-orange-500/30 border-t-orange-500 animate-spin" />
      </div>
    }>
      <TOAContent />
    </Suspense>
  );
}
