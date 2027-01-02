export const TTS_ENGINE_SETTING_KEY = 'tts_engine_config';

export type TtsVoiceGender = 'pria' | 'wanita';
export type TtsProviderId = 'gemini' | 'elevenlabs' | 'google-cloud' | 'azure' | 'fallback-translate';
export type TtsPriority = 'gemini_first' | 'elevenlabs_first' | 'google_first' | 'azure_first';

export interface TtsEngineConfig {
  /** API Key Google AI Studio (Gemini) — gratis, TANPA kartu pembayaran. */
  gemini_api_key: string;
  gemini_voice_pria: string;
  gemini_voice_wanita: string;
  gemini_model: string;
  /** API Key ElevenLabs — gratis 10.000 kredit/bln, TANPA kartu pembayaran. */
  elevenlabs_api_key: string;
  elevenlabs_voice_pria: string;
  elevenlabs_voice_wanita: string;
  elevenlabs_model: string;
  google_api_key: string;
  azure_speech_key: string;
  azure_region: string;
  prioritas: TtsPriority;
}

export const DEFAULT_GEMINI_TTS_MODEL = 'gemini-2.5-flash-preview-tts';
export const DEFAULT_ELEVENLABS_TTS_MODEL = 'eleven_flash_v2_5';

/** Pool model gratis Gemini TTS (tiap model punya jatah RPD terpisah di AI Studio Free Tier). */
export const GEMINI_FREE_TTS_MODEL_POOL: string[] = [
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-3.1-flash-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts',
];

export const ELEVENLABS_MODEL_OPTIONS: { id: string; label: string; desc: string }[] = [
  { id: 'eleven_flash_v2_5', label: 'Flash v2.5 (Hemat 2x)', desc: '0,5 kredit/karakter (~20 rb kar/bln gratis), sangat cepat' },
  { id: 'eleven_multilingual_v2', label: 'Multilingual v2', desc: '1 kredit/karakter (~10 rb kar/bln gratis), ekspresi sangat kaya' },
];

/** Suara bawaan Gemini TTS (nama resmi prebuilt voice). */
export const GEMINI_TTS_VOICES: { pria: { name: string; desc: string }[]; wanita: { name: string; desc: string }[] } = {
  pria: [
    { name: 'Charon', desc: 'Informatif, berwibawa' },
    { name: 'Orus', desc: 'Tegas, mantap' },
    { name: 'Iapetus', desc: 'Jernih' },
    { name: 'Algieba', desc: 'Halus, lembut' },
    { name: 'Rasalgethi', desc: 'Informatif' },
    { name: 'Schedar', desc: 'Datar, tenang' },
    { name: 'Alnilam', desc: 'Tegas' },
    { name: 'Sadaltager', desc: 'Berpengetahuan' },
    { name: 'Achird', desc: 'Ramah' },
    { name: 'Umbriel', desc: 'Santai' },
    { name: 'Enceladus', desc: 'Berbisik, lembut' },
    { name: 'Fenrir', desc: 'Bersemangat' },
    { name: 'Puck', desc: 'Ceria' },
  ],
  wanita: [
    { name: 'Kore', desc: 'Tegas, jelas' },
    { name: 'Sulafat', desc: 'Hangat' },
    { name: 'Aoede', desc: 'Ringan, mengalir' },
    { name: 'Leda', desc: 'Muda, segar' },
    { name: 'Despina', desc: 'Halus' },
    { name: 'Erinome', desc: 'Jernih' },
    { name: 'Gacrux', desc: 'Dewasa' },
    { name: 'Vindemiatrix', desc: 'Lembut' },
    { name: 'Achernar', desc: 'Lembut' },
    { name: 'Autonoe', desc: 'Cerah' },
    { name: 'Callirrhoe', desc: 'Santai' },
    { name: 'Zephyr', desc: 'Cerah' },
  ],
};

export const DEFAULT_TTS_ENGINE_CONFIG: TtsEngineConfig = {
  gemini_api_key: '',
  gemini_voice_pria: 'Charon',
  gemini_voice_wanita: 'Kore',
  gemini_model: DEFAULT_GEMINI_TTS_MODEL,
  elevenlabs_api_key: '',
  elevenlabs_voice_pria: '',
  elevenlabs_voice_wanita: '',
  elevenlabs_model: DEFAULT_ELEVENLABS_TTS_MODEL,
  google_api_key: '',
  azure_speech_key: '',
  azure_region: 'southeastasia',
  prioritas: 'gemini_first',
};

export const GOOGLE_CLOUD_VOICES: Record<'id' | 'ar' | 'en', { languageCode: string; pria: string; wanita: string }> = {
  id: { languageCode: 'id-ID', pria: 'id-ID-Wavenet-B', wanita: 'id-ID-Wavenet-A' },
  ar: { languageCode: 'ar-XA', pria: 'ar-XA-Wavenet-B', wanita: 'ar-XA-Wavenet-A' },
  en: { languageCode: 'en-US', pria: 'en-US-Neural2-D', wanita: 'en-US-Neural2-F' },
};

export const AZURE_NEURAL_VOICES: Record<'id' | 'ar' | 'jv' | 'en', { locale: string; pria: string; wanita: string }> = {
  id: { locale: 'id-ID', pria: 'id-ID-ArdiNeural', wanita: 'id-ID-GadisNeural' },
  ar: { locale: 'ar-SA', pria: 'ar-SA-HamedNeural', wanita: 'ar-SA-ZariyahNeural' },
  jv: { locale: 'jv-ID', pria: 'jv-ID-DimasNeural', wanita: 'jv-ID-SitiNeural' },
  en: { locale: 'en-US', pria: 'en-US-AndrewNeural', wanita: 'en-US-JennyNeural' },
};

export function normalizeTtsVoice(raw?: string | null): TtsVoiceGender {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'wanita' || s === 'female' || s === 'perempuan' || s === 'putri') {
    return 'wanita';
  }
  return 'pria';
}

export function sanitizeTtsEngineConfig(raw: unknown): TtsEngineConfig {
  let parsed: any = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { ...DEFAULT_TTS_ENGINE_CONFIG };
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ...DEFAULT_TTS_ENGINE_CONFIG };
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ...DEFAULT_TTS_ENGINE_CONFIG };
  }

  const rawRegion = String(parsed.azure_region || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  const prioritas: TtsPriority =
    parsed.prioritas === 'azure_first' ||
    parsed.prioritas === 'google_first' ||
    parsed.prioritas === 'elevenlabs_first' ||
    parsed.prioritas === 'gemini_first'
      ? parsed.prioritas
      : DEFAULT_TTS_ENGINE_CONFIG.prioritas;
  const cleanVoice = (v: unknown, fallback: string) => {
    const s = String(v || '').trim().replace(/[^A-Za-z]/g, '').slice(0, 40);
    return s || fallback;
  };
  const cleanModel = String(parsed.gemini_model || '').trim().replace(/^models\//, '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80);
  const cleanElevenVoiceId = (v: unknown) =>
    String(v || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  const cleanElevenModel = String(parsed.elevenlabs_model || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(0, 64);

  return {
    gemini_api_key: String(parsed.gemini_api_key || '').trim().slice(0, 256),
    gemini_voice_pria: cleanVoice(parsed.gemini_voice_pria, DEFAULT_TTS_ENGINE_CONFIG.gemini_voice_pria),
    gemini_voice_wanita: cleanVoice(parsed.gemini_voice_wanita, DEFAULT_TTS_ENGINE_CONFIG.gemini_voice_wanita),
    gemini_model: cleanModel || DEFAULT_GEMINI_TTS_MODEL,
    elevenlabs_api_key: String(parsed.elevenlabs_api_key || '').trim().slice(0, 256),
    elevenlabs_voice_pria: cleanElevenVoiceId(parsed.elevenlabs_voice_pria),
    elevenlabs_voice_wanita: cleanElevenVoiceId(parsed.elevenlabs_voice_wanita),
    elevenlabs_model: cleanElevenModel || DEFAULT_ELEVENLABS_TTS_MODEL,
    google_api_key: String(parsed.google_api_key || '').trim().slice(0, 256),
    azure_speech_key: String(parsed.azure_speech_key || '').trim().slice(0, 256),
    azure_region: rawRegion || 'southeastasia',
    prioritas,
  };
}

export function escapeXml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
