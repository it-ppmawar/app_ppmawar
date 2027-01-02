import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { listElevenLabsUsableVoices } from '@/lib/panggilan/ttsEngine';

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const payload = verifyToken(token) as any;
    if (!payload || payload.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const result = await listElevenLabsUsableVoices();
    if (result.error && result.voices.length === 0) {
      return NextResponse.json({ success: false, error: result.error, voices: [] }, { status: 400 });
    }
    return NextResponse.json(
      { success: true, voices: result.voices },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[ElevenLabs Voices Error]', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Gagal memuat suara ElevenLabs' },
      { status: 500 }
    );
  }
}
