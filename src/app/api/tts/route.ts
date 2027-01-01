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
  if (
    requestedProvider === 'gemini' ||
    requestedProvider === 'google-cloud' ||
    requestedProvider === 'azure' ||
    requestedProvider === 'fallback-translate'
  ) {
    try {
      const cookieStore = await cookies();
      const token = cookieStore.get('token')?.value;
      const payload = token ? (verifyToken(token) as any) : null;
      if (payload && payload.role === 'admin') {
        forceProvider = requestedProvider;
      }
    } catch {
      forceProvider = null;
    }
  }

  try {
    const result = await synthesizeTtsAudio({
      text,
      lang,
      voice,
      forceProvider,
    });

    return new NextResponse(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        'Content-Type': result.contentType,
        'Cache-Control': result.nativeVoice
          ? 'public, max-age=86400, s-maxage=86400'
          : 'private, max-age=300',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'X-TTS-Provider, X-TTS-Voice-Native, X-TTS-Cache',
        'X-TTS-Provider': result.provider,
        'X-TTS-Voice-Native': result.nativeVoice ? '1' : '0',
        'X-TTS-Cache': result.cacheHit ? 'HIT' : 'MISS',
      },
    });
  } catch (err: any) {
    console.error('[TTS Proxy Error]', err);
    return NextResponse.json({ error: err.message || 'Failed to fetch TTS' }, { status: 500 });
  }
}
