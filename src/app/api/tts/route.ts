import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { checkServerTextFilter } from '@/lib/panggilan/textFilterServer';
import { synthesizeTtsAudio } from '@/lib/panggilan/ttsEngine';
import { TtsProviderId } from '@/lib/panggilan/ttsConfig';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const text = searchParams.get('text') || searchParams.get('q') || '';
  const lang = searchParams.get('lang') || searchParams.get('tl') || 'id';
  const voice = searchParams.get('voice') || searchParams.get('gender') || 'pria';
  const requestedProvider = searchParams.get('force_provider') || '';
  const requestedRefresh = searchParams.get('refresh') === '1';

  if (!text.trim()) {
    return NextResponse.json({ error: 'Text is required' }, { status: 400 });
  }

  const filterCheck = await checkServerTextFilter(text);
  if (filterCheck.blocked) {
    return NextResponse.json(
      {
        error: filterCheck.pesan,
        filtered: true,
        matched_masked: filterCheck.maskedWords,
      },
      { status: 400 }
    );
  }

  let forceProvider: TtsProviderId | null = null;
  let refreshCache = false;
  const wantsValidForceProvider =
    requestedProvider === 'gemini' ||
    requestedProvider === 'elevenlabs' ||
    requestedProvider === 'google-cloud' ||
    requestedProvider === 'azure' ||
    requestedProvider === 'fallback-translate';
  if (wantsValidForceProvider || requestedRefresh) {
    try {
      const cookieStore = await cookies();
      const token = cookieStore.get('token')?.value;
      const payload = token ? (verifyToken(token) as any) : null;
      if (payload && payload.role === 'admin') {
        if (wantsValidForceProvider) {
          forceProvider = requestedProvider;
        }
        if (requestedRefresh) {
          refreshCache = true;
        }
      }
    } catch {
      forceProvider = null;
      refreshCache = false;
    }
  }

  try {
    const result = await synthesizeTtsAudio({
      text,
      lang,
      voice,
      forceProvider,
      refresh: refreshCache,
    });

    return new NextResponse(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        'Content-Type': result.contentType,
        // Server sudah menyimpan cache audio per provider/model/suara; matikan cache HTTP browser/CDN
        // agar perubahan mesin atau karakter suara di Pengaturan langsung sinkron di semua halaman.
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'X-TTS-Provider, X-TTS-Voice-Native, X-TTS-Cache',
        'X-TTS-Provider': result.provider,
        'X-TTS-Voice-Native': result.nativeVoice ? '1' : '0',
        'X-TTS-Cache': result.cacheHit ? 'HIT' : 'MISS',
      },
    });
  } catch (err: any) {
    console.error('[TTS Proxy Error]', err);
    // Saat admin memaksa provider tertentu (uji suara di Pengaturan), kembalikan 400 agar
    // sidecar Rust meneruskan pesan error asli ke layar (tidak diam-diam jatuh ke Google Translate).
    if (forceProvider) {
      return NextResponse.json(
        {
          error: err.message || 'Failed to fetch TTS',
          force_provider_failed: true,
        },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: err.message || 'Failed to fetch TTS' }, { status: 500 });
  }
}
