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
  isValidHHmm,
  sanitizeBahasa,
  sanitizeHariList,
  sanitizeJenisSuara,
  sanitizeModeSuara,
  sanitizeNadaBel,
  sanitizeStringList,
  sanitizeTargetRoles,
  sanitizeTtsSegments,
} from '@/lib/panggilan/bellChimes';
import {
  bumpBellScheduleVersion,
  ensurePanggilanRutinDB,
  getBellAutoSyncConfig,
  getBellScheduleVersion,
  isModeLiburActive,
  mapRowToBellRoutine,
} from '@/lib/panggilan/ensurePanggilanRutinDB';
import { resolveBellEntriesForDate } from '@/lib/panggilan/bellScheduler';
import { checkServerTextFilter } from '@/lib/panggilan/textFilterServer';

export const dynamic = 'force-dynamic';

function canManage(role?: string): boolean {
  const r = String(role || '').toLowerCase();
  return r === 'admin' || r === 'staff';
}

function canView(role?: string, isPengasuh?: boolean): boolean {
  const r = String(role || '').toLowerCase();
  return Boolean(
    isPengasuh ||
    r === 'admin' ||
    r === 'staff' ||
    r.includes('pengasuh') ||
    r.includes('petugas_panggilan')
  );
}

async function fetchAvailableAsramas(): Promise<string[]> {
  const found = new Set<string>();
  try {
    const [kRows] = await pool.execute<RowDataPacket[]>(
      `SELECT DISTINCT nama_asrama FROM kamar WHERE nama_asrama IS NOT NULL AND TRIM(nama_asrama) != '' ORDER BY nama_asrama ASC`
    );
    kRows.forEach((r) => {
      const val = String(r.nama_asrama || '').trim();
      if (val) found.add(val);
    });
  } catch { /* non-fatal */ }

  try {
    const [uRows] = await pool.execute<RowDataPacket[]>(
      `SELECT DISTINCT asrama FROM users
       WHERE role LIKE '%petugas_panggilan%' AND asrama IS NOT NULL AND TRIM(asrama) != '' AND LOWER(TRIM(asrama)) != 'semua'
       ORDER BY asrama ASC`
    );
    uRows.forEach((r) => {
      const val = String(r.asrama || '').trim();
      if (val) found.add(val.startsWith('Asrama ') ? val : `Asrama ${val}`);
    });
  } catch { /* non-fatal */ }

  return Array.from(found).sort((a, b) => a.localeCompare(b, 'id'));
}

export async function GET(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Token invalid' }, { status: 401 });
    if (!canView(payload.role, payload.isPengasuh || payload.is_pengasuh)) {
      return NextResponse.json({ error: 'Akses ditolak' }, { status: 403 });
    }

    await ensurePanggilanRutinDB();

    const [routineRows] = await pool.execute<RowDataPacket[]>(
      `SELECT * FROM panggilan_rutin ORDER BY jam ASC, urutan ASC, id ASC`
    );
    const routines = routineRows.map(mapRowToBellRoutine);

    const now = new Date();
    const wib = getWibParts(now);
    const autoSync = await getBellAutoSyncConfig();
    const modeLibur = await isModeLiburActive();
    const scheduleVersion = await getBellScheduleVersion();

    const todaySchedule = await resolveBellEntriesForDate(now, {
      onlyEnabled: true,
      cachedAutoConfig: autoSync,
      cachedModeLibur: modeLibur,
    });

    const [logRows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, rutin_key, tanggal, jam, label, sumber, nada_bel, mode_suara,
              teks_panggilan, target_asrama_list, target_roles, toa_inserted,
              push_sent, push_targeted,
              DATE_FORMAT(executed_at, '%Y-%m-%d %H:%i:%s') as executed_at_str,
              UNIX_TIMESTAMP(executed_at) as executed_epoch
       FROM panggilan_rutin_log
       ORDER BY id DESC
       LIMIT 30`
    );

    const logs = logRows.map((l: any) => ({
      ...l,
      executed_at_iso: l.executed_epoch ? new Date(Number(l.executed_epoch) * 1000).toISOString() : null,
      target_asrama_list: sanitizeStringList(l.target_asrama_list),
      target_roles: sanitizeTargetRoles(l.target_roles),
    }));

    const asramaList = await fetchAvailableAsramas();

    return NextResponse.json({
      success: true,
      now_wib: wib,
      mode_libur: modeLibur,
      schedule_version: scheduleVersion,
      routines,
      auto_sync: autoSync,
      today_schedule: todaySchedule,
      logs,
      asrama_list: asramaList,
      can_manage: canManage(payload.role),
    });
  } catch (err: any) {
    console.error('[API Panggilan Rutin GET]', err?.message || err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = verifyToken(token) as any;
    if (!payload || !canManage(payload.role)) {
      return NextResponse.json({ error: 'Hanya Admin/Staff yang dapat mengelola jadwal bell' }, { status: 403 });
    }

    await ensurePanggilanRutinDB();
    const body = await request.json();

    const label = String(body.label || '').trim();
    const jam = String(body.jam || '').trim();
    if (!label) {
      return NextResponse.json({ error: 'Nama / label jadwal wajib diisi' }, { status: 400 });
    }
    if (!isValidHHmm(jam)) {
      return NextResponse.json({ error: 'Format jam harus HH:mm (mis. 07:00)' }, { status: 400 });
    }

    const modeSuara = sanitizeModeSuara(body.mode_suara);
    const nadaBel = sanitizeNadaBel(body.nada_bel);
    const segmenTts = modeSuara === 'bell_only' ? [] : sanitizeTtsSegments(body.segmen_tts);
    const teksPanggilan =
      modeSuara === 'bell_only'
        ? ''
        : segmenTts.length > 0
        ? buildCombinedTtsText(segmenTts, String(body.teks_panggilan || '').trim())
        : String(body.teks_panggilan || '').trim();
    const bahasaUtama = segmenTts.length > 0 ? segmenTts[0].bahasa : sanitizeBahasa(body.bahasa);
    const segmenTtsJson = segmenTts.length > 1 ? JSON.stringify(segmenTts) : null;

    if (modeSuara === 'tts_only' && !teksPanggilan) {
      return NextResponse.json({ error: 'Teks pengumuman wajib diisi untuk mode suara saja' }, { status: 400 });
    }
    if (modeSuara === 'bell_and_tts' && !teksPanggilan && nadaBel === 'tanpa_bel') {
      return NextResponse.json({ error: 'Pilih nada bel atau isi teks pengumuman' }, { status: 400 });
    }

    const filterCheck = await checkServerTextFilter([
      label,
      teksPanggilan,
      ...segmenTts.map((s) => s.teks),
    ]);
    if (filterCheck.blocked) {
      return NextResponse.json({ error: filterCheck.pesan, filtered: true }, { status: 400 });
    }

    const hari = sanitizeHariList(body.hari);
    const targetAsrama = sanitizeStringList(body.target_asrama);
    const targetRoles = body.target_roles !== undefined
      ? sanitizeTargetRoles(body.target_roles)
      : [...ALL_BELL_TARGET_ROLES];

    const [res]: any = await pool.execute(
      `INSERT INTO panggilan_rutin
        (label, jam, hari, aktif, sumber, ikuti_mode_libur, mode_suara, nada_bel,
         teks_panggilan, bahasa, segmen_tts, jenis_suara, pengulangan, volume, rate,
         target_asrama, kirim_toa, kirim_push, target_roles, urutan, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        label.slice(0, 150),
        jam,
        JSON.stringify(hari),
        body.aktif === false ? 0 : 1,
        body.sumber === 'impor' ? 'impor' : 'custom',
        body.ikuti_mode_libur === false ? 0 : 1,
        modeSuara,
        nadaBel,
        teksPanggilan,
        bahasaUtama,
        segmenTtsJson,
        sanitizeJenisSuara(body.jenis_suara),
        clampPengulangan(body.pengulangan, 1),
        clampVolume(body.volume, 1.0),
        clampRate(body.rate, 0.88),
        JSON.stringify(targetAsrama),
        body.kirim_toa === false ? 0 : 1,
        body.kirim_push === false ? 0 : 1,
        JSON.stringify(targetRoles),
        Number(body.urutan || 0) || 0,
        Number(payload.userId || payload.id || 0) || null,
      ]
    );

    const version = await bumpBellScheduleVersion();
    return NextResponse.json({
      success: true,
      id: res.insertId,
      schedule_version: version,
      message: `Jadwal bell "${label}" (${jam} WIB) berhasil ditambahkan.`,
    });
  } catch (err: any) {
    console.error('[API Panggilan Rutin POST]', err?.message || err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = verifyToken(token) as any;
    if (!payload || !canManage(payload.role)) {
      return NextResponse.json({ error: 'Hanya Admin/Staff yang dapat mengubah jadwal bell' }, { status: 403 });
    }

    await ensurePanggilanRutinDB();
    const body = await request.json();
    const id = Number(body.id || 0);
    if (!id) {
      return NextResponse.json({ error: 'ID jadwal wajib disertakan' }, { status: 400 });
    }

    // Quick toggle aktif saja
    if (body.toggle_only && typeof body.aktif === 'boolean') {
      await pool.execute(
        `UPDATE panggilan_rutin SET aktif = ? WHERE id = ?`,
        [body.aktif ? 1 : 0, id]
      );
      const version = await bumpBellScheduleVersion();
      return NextResponse.json({
        success: true,
        schedule_version: version,
        message: body.aktif ? 'Jadwal bell diaktifkan.' : 'Jadwal bell dinonaktifkan.',
      });
    }

    const label = String(body.label || '').trim();
    const jam = String(body.jam || '').trim();
    if (!label) {
      return NextResponse.json({ error: 'Nama / label jadwal wajib diisi' }, { status: 400 });
    }
    if (!isValidHHmm(jam)) {
      return NextResponse.json({ error: 'Format jam harus HH:mm (mis. 07:00)' }, { status: 400 });
    }

    const modeSuara = sanitizeModeSuara(body.mode_suara);
    const nadaBel = sanitizeNadaBel(body.nada_bel);
    const segmenTts = modeSuara === 'bell_only' ? [] : sanitizeTtsSegments(body.segmen_tts);
    const teksPanggilan =
      modeSuara === 'bell_only'
        ? ''
        : segmenTts.length > 0
        ? buildCombinedTtsText(segmenTts, String(body.teks_panggilan || '').trim())
        : String(body.teks_panggilan || '').trim();
    const bahasaUtama = segmenTts.length > 0 ? segmenTts[0].bahasa : sanitizeBahasa(body.bahasa);
    const segmenTtsJson = segmenTts.length > 1 ? JSON.stringify(segmenTts) : null;

    if (modeSuara === 'tts_only' && !teksPanggilan) {
      return NextResponse.json({ error: 'Teks pengumuman wajib diisi untuk mode suara saja' }, { status: 400 });
    }
    if (modeSuara === 'bell_and_tts' && !teksPanggilan && nadaBel === 'tanpa_bel') {
      return NextResponse.json({ error: 'Pilih nada bel atau isi teks pengumuman' }, { status: 400 });
    }

    const filterCheck = await checkServerTextFilter([
      label,
      teksPanggilan,
      ...segmenTts.map((s) => s.teks),
    ]);
    if (filterCheck.blocked) {
      return NextResponse.json({ error: filterCheck.pesan, filtered: true }, { status: 400 });
    }

    const hari = sanitizeHariList(body.hari);
    const targetAsrama = sanitizeStringList(body.target_asrama);
    const targetRoles = body.target_roles !== undefined
      ? sanitizeTargetRoles(body.target_roles)
      : [...ALL_BELL_TARGET_ROLES];

    await pool.execute(
      `UPDATE panggilan_rutin
       SET label = ?, jam = ?, hari = ?, aktif = ?, ikuti_mode_libur = ?,
           mode_suara = ?, nada_bel = ?, teks_panggilan = ?, bahasa = ?, segmen_tts = ?,
           jenis_suara = ?, pengulangan = ?, volume = ?, rate = ?,
           target_asrama = ?, kirim_toa = ?, kirim_push = ?, target_roles = ?, urutan = ?
       WHERE id = ?`,
      [
        label.slice(0, 150),
        jam,
        JSON.stringify(hari),
        body.aktif === false ? 0 : 1,
        body.ikuti_mode_libur === false ? 0 : 1,
        modeSuara,
        nadaBel,
        teksPanggilan,
        bahasaUtama,
        segmenTtsJson,
        sanitizeJenisSuara(body.jenis_suara),
        clampPengulangan(body.pengulangan, 1),
        clampVolume(body.volume, 1.0),
        clampRate(body.rate, 0.88),
        JSON.stringify(targetAsrama),
        body.kirim_toa === false ? 0 : 1,
        body.kirim_push === false ? 0 : 1,
        JSON.stringify(targetRoles),
        Number(body.urutan || 0) || 0,
        id,
      ]
    );

    const version = await bumpBellScheduleVersion();
    return NextResponse.json({
      success: true,
      schedule_version: version,
      message: `Jadwal bell "${label}" berhasil diperbarui.`,
    });
  } catch (err: any) {
    console.error('[API Panggilan Rutin PUT]', err?.message || err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const payload = verifyToken(token) as any;
    if (!payload || !canManage(payload.role)) {
      return NextResponse.json({ error: 'Hanya Admin/Staff yang dapat menghapus jadwal bell' }, { status: 403 });
    }

    await ensurePanggilanRutinDB();
    const body = await request.json().catch(() => ({}));
    const id = Number(body.id || 0);
    if (!id) {
      return NextResponse.json({ error: 'ID jadwal wajib disertakan' }, { status: 400 });
    }

    await pool.execute(`DELETE FROM panggilan_rutin WHERE id = ?`, [id]);
    const version = await bumpBellScheduleVersion();
    return NextResponse.json({
      success: true,
      schedule_version: version,
      message: 'Jadwal bell berhasil dihapus.',
    });
  } catch (err: any) {
    console.error('[API Panggilan Rutin DELETE]', err?.message || err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
