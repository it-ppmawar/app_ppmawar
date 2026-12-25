import { NextResponse } from 'next/server';
import { verifyToken } from '@/lib/auth/jwt';
import { getRequestToken } from '@/lib/auth/requestToken';
import { sanitizeBellAutoSyncConfig } from '@/lib/panggilan/bellChimes';
import { checkServerTextFilter } from '@/lib/panggilan/textFilterServer';
import {
  ensurePanggilanRutinDB,
  getBellAutoSyncConfig,
  getBellScheduleVersion,
  saveBellAutoSyncConfig,
} from '@/lib/panggilan/ensurePanggilanRutinDB';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Token invalid' }, { status: 401 });

    await ensurePanggilanRutinDB();
    const config = await getBellAutoSyncConfig();
    const version = await getBellScheduleVersion();
    return NextResponse.json({ success: true, data: config, schedule_version: version });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = verifyToken(token) as any;
    const role = String(payload?.role || '').toLowerCase();
    if (!payload || (role !== 'admin' && role !== 'staff')) {
      return NextResponse.json({ error: 'Hanya Admin/Staff yang dapat mengubah sinkronisasi otomatis' }, { status: 403 });
    }

    await ensurePanggilanRutinDB();
    const body = await request.json().catch(() => ({}));
    const config = sanitizeBellAutoSyncConfig(body);
    const textsToCheck: string[] = [];
    for (const cfg of [config.madin, config.quran, config.kegiatan]) {
      textsToCheck.push(cfg.teks_sebelum, cfg.teks_mulai, cfg.teks_selesai);
      if (cfg.teks_per_bahasa) {
        Object.values(cfg.teks_per_bahasa).forEach((entry) => {
          if (entry) {
            textsToCheck.push(entry.teks_sebelum, entry.teks_mulai, entry.teks_selesai);
          }
        });
      }
    }
    const filterCheck = await checkServerTextFilter(textsToCheck);
    if (filterCheck.blocked) {
      return NextResponse.json({ error: filterCheck.pesan, filtered: true }, { status: 400 });
    }
    await saveBellAutoSyncConfig(config);
    const version = await getBellScheduleVersion();

    return NextResponse.json({
      success: true,
      data: config,
      schedule_version: version,
      message: 'Pengaturan sinkronisasi jadwal otomatis berhasil disimpan.',
    });
  } catch (err: any) {
    console.error('[API Bell AutoSync PUT]', err?.message || err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
