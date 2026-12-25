export const TTS_ENGINE_SETTING_KEY = 'tts_engine_config';

export type TtsVoiceGender = 'pria' | 'wanita';
export type TtsProviderId = 'google-cloud' | 'azure' | 'fallback-translate';
export type TtsPriority = 'google_first' | 'azure_first';

export interface TtsEngineConfig {
  google_api_key: string;
  azure_speech_key: string;
  azure_region: string;
  prioritas: TtsPriority;
}

export const DEFAULT_TTS_ENGINE_CONFIG: TtsEngineConfig = {
  google_api_key: '',
  azure_speech_key: '',
  azure_region: 'southeastasia',
  prioritas: 'google_first',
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
  const prioritas: TtsPriority = parsed.prioritas === 'azure_first' ? 'azure_first' : 'google_first';

  return {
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
