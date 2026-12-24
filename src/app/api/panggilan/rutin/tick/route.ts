import { NextResponse } from 'next/server';
import { runBellTick } from '@/lib/panggilan/bellScheduler';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Endpoint internal yang dipanggil cron setiap menit oleh server.js (timezone Asia/Jakarta).
 * Dilindungi secret internal dalam proses Node.js yang sama atau env CRON_SECRET.
 */
export async function POST(request: Request) {
  try {
    const provided = request.headers.get('x-bell-secret') || '';
    const runtimeSecret = process.env.BELL_INTERNAL_SECRET || '';
    const envSecret = process.env.BELL_CRON_SECRET || process.env.CRON_SECRET || '';

    const validRuntime = Boolean(runtimeSecret) && provided === runtimeSecret;
    const validEnv = Boolean(envSecret) && provided === envSecret;

    if (!validRuntime && !validEnv) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const result = await runBellTick(new Date());
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[API Bell Tick POST]', err?.message || err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
