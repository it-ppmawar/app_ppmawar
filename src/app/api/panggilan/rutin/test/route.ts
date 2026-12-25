import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { verifyToken } from '@/lib/auth/jwt';
import { getRequestToken } from '@/lib/auth/requestToken';
import {
  ALL_BELL_TARGET_ROLES,
  buildCombinedTtsText,
  clampPengulangan,
  clampRate,
  clampVolume,
  getWibParts,
  sanitizeBahasa,
  sanitizeJenisSuara,
  sanitizeModeSuara,
  sanitizeNadaBel,
  sanitizeStringList,
  sanitizeTargetRoles,
  sanitizeTtsSegments,
} from '@/lib/panggilan/bellChimes';
import { ensurePanggilanRutinDB, mapRowToBellRoutine } from '@/lib/panggilan/ensurePanggilanRutinDB';
import { dispatchBellEntry, ResolvedBellEntry } from '@/lib/panggilan/bellScheduler';
import { checkServerTextFilter } from '@/lib/panggilan/textFilterServer';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = verifyToken(token) as any;
    const role = String(payload?.role || '').toLowerCase();
    if (!payload || (role !== 'admin' && role !== 'staff')) {
      return NextResponse.json({ error: 'Hanya Admin/Staff yang dapat menguji bell madrasah' }, { status: 403 });
    }

    await ensurePanggilanRutinDB();
    const body = await request.json().catch(() => ({}));
    const wib = getWibParts();

    let entry: ResolvedBellEntry;
    if (body.id) {
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT * FROM panggilan_rutin WHERE id = ? LIMIT 1`,
        [Number(body.id)]
      );
      if (rows.length === 0) {
        return NextResponse.json({ error: 'Jadwal bell tidak ditemukan' }, { status: 404 });
      }
      const rec = mapRowToBellRoutine(rows[0]);
      entry = {
        rutin_key: `rutin_${rec.id}`,
        sumber: 'custom',
        rutin_id: rec.id,
        label: `[TES] ${rec.label}`,
        tanggal: wib.tanggal,
        jam: wib.jam,
        trigger_epoch_ms: Date.now(),
        ikuti_mode_libur: false,
        mode_suara: rec.mode_suara,
        nada_bel: rec.nada_bel,
        teks_panggilan: rec.mode_suara === 'bell_only' ? '' : rec.teks_panggilan,
        bahasa: rec.bahasa,
        segmen_tts: rec.mode_suara === 'bell_only' ? [] : (rec.segmen_tts || []),
        jenis_suara: rec.jenis_suara,
        pengulangan: rec.pengulangan,
        volume: rec.volume,
        rate: rec.rate,
        target_asrama: rec.target_asrama,
        kirim_toa: body.kirim_toa !== undefined ? Boolean(body.kirim_toa) : rec.kirim_toa,
        kirim_push: body.kirim_push !== undefined ? Boolean(body.kirim_push) : rec.kirim_push,
        target_roles: rec.target_roles.length > 0 ? rec.target_roles : [...ALL_BELL_TARGET_ROLES],
      };
    } else {
      const modeSuara = sanitizeModeSuara(body.mode_suara);
      const segmenTts = modeSuara === 'bell_only' ? [] : sanitizeTtsSegments(body.segmen_tts);
      const teksPanggilan =
        modeSuara === 'bell_only'
          ? ''
          : segmenTts.length > 0
          ? buildCombinedTtsText(segmenTts, String(body.teks_panggilan || '').trim())
          : String(body.teks_panggilan || '').trim();
      entry = {
        rutin_key: `test_manual`,
        sumber: 'custom',
        label: String(body.label || '[TES] Bell Madrasah').trim().slice(0, 150),
        tanggal: wib.tanggal,
        jam: wib.jam,
        trigger_epoch_ms: Date.now(),
        ikuti_mode_libur: false,
        mode_suara: modeSuara,
        nada_bel: sanitizeNadaBel(body.nada_bel),
        teks_panggilan: teksPanggilan,
        bahasa: segmenTts.length > 0 ? segmenTts[0].bahasa : sanitizeBahasa(body.bahasa),
        segmen_tts: segmenTts.length > 1 ? segmenTts : [],
        jenis_suara: sanitizeJenisSuara(body.jenis_suara),
        pengulangan: clampPengulangan(body.pengulangan, 1),
        volume: clampVolume(body.volume, 1.0),
        rate: clampRate(body.rate, 0.88),
        target_asrama: sanitizeStringList(body.target_asrama),
        kirim_toa: body.kirim_toa !== false,
        kirim_push: body.kirim_push !== false,
        target_roles: body.target_roles !== undefined
          ? sanitizeTargetRoles(body.target_roles)
          : [...ALL_BELL_TARGET_ROLES],
      };
    }

    const filterCheck = await checkServerTextFilter([
      entry.label,
      entry.teks_panggilan,
      ...((entry.segmen_tts || []).map((s) => s.teks)),
    ]);
    if (filterCheck.blocked) {
      return NextResponse.json({ error: filterCheck.pesan, filtered: true }, { status: 400 });
    }

    const res = await dispatchBellEntry(entry, {
      isTest: true,
      pemanggilNama: payload.username ? `Tes Bell (${payload.username})` : 'Tes Bell Admin',
    });

    return NextResponse.json({
      success: true,
      ...res,
      message: `Tes bell dikirim! (TOA: ${res.toaInserted} target, Web Push: ${res.pushSent}/${res.pushTargeted} perangkat)`,
    });
  } catch (err: any) {
    console.error('[API Bell Test POST]', err?.message || err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
