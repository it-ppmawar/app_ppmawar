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
  getBellDefaultTexts,
  renderBellTemplate,
  sanitizeBahasa,
  sanitizeBahasaList,
  sanitizeJenisSuara,
  sanitizeModeSuara,
  sanitizeNadaBel,
  sanitizeStringList,
  sanitizeTargetRoles,
  TtsSegment,
} from '@/lib/panggilan/bellChimes';
import { bumpBellScheduleVersion, ensurePanggilanRutinDB } from '@/lib/panggilan/ensurePanggilanRutinDB';
import { getUniqueImportCandidates } from '@/lib/panggilan/bellScheduler';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = verifyToken(token) as any;
    const role = String(payload?.role || '').toLowerCase();
    if (!payload || (role !== 'admin' && role !== 'staff')) {
      return NextResponse.json({ error: 'Akses ditolak' }, { status: 403 });
    }

    await ensurePanggilanRutinDB();
    const url = new URL(request.url);
    const bahasa = sanitizeBahasa(url.searchParams.get('bahasa') || 'id');
    const candidates = await getUniqueImportCandidates(bahasa);

    const [existingRows] = await pool.execute<RowDataPacket[]>(
      `SELECT jam, label FROM panggilan_rutin`
    );
    const existingKeys = new Set(
      existingRows.map((r) => `${String(r.jam).slice(0, 5)}|${String(r.label).toLowerCase().trim()}`)
    );

    const enriched = candidates.map((c) => ({
      ...c,
      already_exists: existingKeys.has(`${c.jam}|${c.suggested_label.toLowerCase().trim()}`),
    }));

    return NextResponse.json({ success: true, data: enriched });
  } catch (err: any) {
    console.error('[API Import Jadwal GET]', err?.message || err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = verifyToken(token) as any;
    const role = String(payload?.role || '').toLowerCase();
    if (!payload || (role !== 'admin' && role !== 'staff')) {
      return NextResponse.json({ error: 'Hanya Admin/Staff yang dapat mengimpor jadwal bell' }, { status: 403 });
    }

    await ensurePanggilanRutinDB();
    const body = await request.json().catch(() => ({}));
    const selectedKeys: string[] = Array.isArray(body.keys)
      ? body.keys.map((k: unknown) => String(k || '').trim()).filter(Boolean)
      : [];

    if (selectedKeys.length === 0) {
      return NextResponse.json({ error: 'Pilih minimal 1 jam jadwal untuk diimpor' }, { status: 400 });
    }

    const modeSuara = sanitizeModeSuara(body.mode_suara || 'bell_and_tts');
    const overrideNada = body.nada_bel ? sanitizeNadaBel(body.nada_bel) : null;
    const bahasaFallback = sanitizeBahasa(body.bahasa || 'id');
    const bahasaList = sanitizeBahasaList(body.bahasa_list, bahasaFallback);
    const bahasa = bahasaList[0];
    const jenisSuara = sanitizeJenisSuara(body.jenis_suara || 'pria');
    const pengulangan = clampPengulangan(body.pengulangan, 1);
    const volume = clampVolume(body.volume, 1.0);
    const rate = clampRate(body.rate, 0.88);
    const targetAsrama = sanitizeStringList(body.target_asrama);
    const targetRoles = body.target_roles !== undefined
      ? sanitizeTargetRoles(body.target_roles)
      : [...ALL_BELL_TARGET_ROLES];
    const kirimToa = body.kirim_toa !== false;
    const kirimPush = body.kirim_push !== false;
    const ikutiModeLibur = body.ikuti_mode_libur !== false;

    const allCandidates = await getUniqueImportCandidates(bahasa);
    const candidateMap = new Map(allCandidates.map((c) => [c.key, c]));

    const [existingRows] = await pool.execute<RowDataPacket[]>(
      `SELECT jam, label FROM panggilan_rutin`
    );
    const existingKeys = new Set(
      existingRows.map((r) => `${String(r.jam).slice(0, 5)}|${String(r.label).toLowerCase().trim()}`)
    );

    let inserted = 0;
    let skipped = 0;
    for (const key of selectedKeys) {
      const c = candidateMap.get(key);
      if (!c) {
        skipped++;
        continue;
      }
      const dedupKey = `${c.jam}|${c.suggested_label.toLowerCase().trim()}`;
      if (existingKeys.has(dedupKey)) {
        skipped++;
        continue;
      }
      existingKeys.add(dedupKey);

      const nada = overrideNada || c.suggested_nada;
      const segments: TtsSegment[] =
        modeSuara === 'bell_only'
          ? []
          : bahasaList.map((lang) => {
              const def = getBellDefaultTexts(c.tipe, lang);
              return {
                bahasa: lang,
                teks: renderBellTemplate(
                  c.event === 'mulai' ? def.teks_mulai : def.teks_selesai,
                  {
                    tipe: c.tipe,
                    jam: c.jam,
                    menit: 0,
                    kelasList: c.kelas_list,
                    jumlahKelas: c.jumlah_kelas,
                  },
                  lang
                ),
              };
            });
      const teks = modeSuara === 'bell_only' ? '' : buildCombinedTtsText(segments, c.suggested_text);
      const segmenJson = modeSuara === 'bell_only' || segments.length <= 1 ? null : JSON.stringify(segments);

      await pool.execute(
        `INSERT INTO panggilan_rutin
          (label, jam, hari, aktif, sumber, ikuti_mode_libur, mode_suara, nada_bel,
           teks_panggilan, bahasa, segmen_tts, jenis_suara, pengulangan, volume, rate,
           target_asrama, kirim_toa, kirim_push, target_roles, urutan, created_by)
         VALUES (?, ?, ?, 1, 'impor', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [
          c.suggested_label.slice(0, 150),
          c.jam,
          JSON.stringify(c.hari),
          ikutiModeLibur ? 1 : 0,
          modeSuara,
          nada,
          teks,
          bahasa,
          segmenJson,
          jenisSuara,
          pengulangan,
          volume,
          rate,
          JSON.stringify(targetAsrama),
          kirimToa ? 1 : 0,
          kirimPush ? 1 : 0,
          JSON.stringify(targetRoles),
          Number(payload.userId || payload.id || 0) || null,
        ]
      );
      inserted++;
    }

    const version = inserted > 0 ? await bumpBellScheduleVersion() : null;
    return NextResponse.json({
      success: true,
      inserted,
      skipped,
      schedule_version: version,
      message: `${inserted} jadwal unik berhasil diimpor${skipped > 0 ? ` (${skipped} dilewati karena sudah ada)` : ''}.`,
    });
  } catch (err: any) {
    console.error('[API Import Jadwal POST]', err?.message || err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
