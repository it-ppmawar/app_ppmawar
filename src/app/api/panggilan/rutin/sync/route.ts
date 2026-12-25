import { NextResponse } from 'next/server';
import { verifyToken } from '@/lib/auth/jwt';
import { getRequestToken } from '@/lib/auth/requestToken';
import { resolveAsrama } from '@/lib/auth/resolveAsrama';
import { getWibParts } from '@/lib/panggilan/bellChimes';
import {
  ensurePanggilanRutinDB,
  getBellAutoSyncConfig,
  getBellScheduleVersion,
  isModeLiburActive,
} from '@/lib/panggilan/ensurePanggilanRutinDB';
import { resolveBellEntriesForDate } from '@/lib/panggilan/bellScheduler';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function isToaAllowedRole(role: string): boolean {
  const lower = (role || '').toLowerCase();
  return ['admin', 'staff', 'petugas_panggilan'].some((r) => lower.includes(r));
}

/**
 * Endpoint sinkronisasi jadwal bell lokal untuk APK Android TOA.
 * Mengembalikan seluruh jadwal bell yang belum lewat dalam 36 jam ke depan
 * agar APK bisa menjadwalkan AlarmManager.setAlarmClock tepat di detik :00 WIB
 * meskipun HP masuk Doze mode atau internet sempat terputus sesaat.
 */
export async function GET(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Token invalid' }, { status: 401 });

    const role = String(payload.role || '');
    if (!isToaAllowedRole(role)) {
      return NextResponse.json({ error: 'Akses ditolak' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    let targetAsrama = (searchParams.get('asrama') || '').trim();

    const roleLower = role.toLowerCase();
    const isAdminOrStaff = roleLower === 'admin' || roleLower === 'staff';
    const isUmum = roleLower === 'petugas_panggilan_umum';

    if (!isAdminOrStaff && !isUmum) {
      const resolved = await resolveAsrama(
        Number(payload.userId || payload.id || 0),
        role,
        String(payload.username || ''),
        payload.asrama || payload.namaAsrama || null
      );
      if (resolved && resolved.toLowerCase() !== 'semua' && resolved !== 'putra' && resolved !== 'putri') {
        targetAsrama = resolved;
      }
    }

    await ensurePanggilanRutinDB();

    const now = new Date();
    const nowMs = now.getTime();
    const tomorrow = new Date(nowMs + 24 * 60 * 60 * 1000);

    const autoConfig = await getBellAutoSyncConfig();
    const modeLibur = await isModeLiburActive();
    const scheduleVersion = await getBellScheduleVersion();

    const [todayEntries, tomorrowEntries] = await Promise.all([
      resolveBellEntriesForDate(now, {
        filterAsrama: targetAsrama,
        onlyEnabled: true,
        cachedAutoConfig: autoConfig,
        cachedModeLibur: modeLibur,
      }),
      resolveBellEntriesForDate(tomorrow, {
        filterAsrama: targetAsrama,
        onlyEnabled: true,
        cachedAutoConfig: autoConfig,
        cachedModeLibur: modeLibur,
      }),
    ]);

    // Kirim entri yang belum lewat lebih dari 10 detik, plus batas 36 jam ke depan
    const horizonMs = nowMs + 36 * 60 * 60 * 1000;
    const allUpcoming = [...todayEntries, ...tomorrowEntries]
      .filter((e) => e.trigger_epoch_ms >= nowMs - 10_000 && e.trigger_epoch_ms <= horizonMs)
      .map((e) => ({
        rutin_key: `${e.rutin_key}_${e.tanggal}_${e.jam}`,
        label: e.label,
        sumber: e.sumber,
        tanggal: e.tanggal,
        jam: e.jam,
        trigger_epoch_ms: e.trigger_epoch_ms,
        mode_suara: e.mode_suara,
        nada_bel: e.nada_bel,
        teks_panggilan: e.teks_panggilan,
        bahasa: e.bahasa,
        segmen_tts: e.segmen_tts && e.segmen_tts.length > 1 ? e.segmen_tts : [],
        jenis_suara: e.jenis_suara,
        pengulangan: e.pengulangan,
        volume: e.volume,
        rate: e.rate,
      }));

    const wib = getWibParts(now);

    return NextResponse.json({
      success: true,
      server_time_ms: nowMs,
      server_date_wib: wib.tanggal,
      server_time_wib: wib.jam,
      asrama: targetAsrama,
      mode_libur: modeLibur,
      schedule_version: scheduleVersion,
      count: allUpcoming.length,
      items: allUpcoming,
    });
  } catch (err: any) {
    console.error('[API Bell Sync GET]', err?.message || err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
