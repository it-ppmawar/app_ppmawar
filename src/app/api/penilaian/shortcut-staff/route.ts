import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { createShortTokensBatch } from '@/lib/auth/shortToken';
import { ensurePenilaianDB } from '@/lib/ensurePenilaianDB';
import { ensureUserColumns } from '@/lib/ensureColumns';
import { resolveStaffWilayah } from '@/lib/auth/resolveAsrama';
import { isNamaKelasInWilayah } from '@/lib/penilaian/penilaianRbac';
import { residualZeroConditionSql } from '@/lib/penilaian/nilaiSql';

export const dynamic = 'force-dynamic';

const noCacheHeaders = {
  'Cache-Control': 'no-store, max-age=0, must-revalidate',
  'Pragma': 'no-cache',
  'Expires': '0',
};

export async function GET(request: Request) {
  try {
    await ensurePenilaianDB();
    await ensureUserColumns();

    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noCacheHeaders });
    }

    const payload = verifyToken(token) as any;
    if (!payload) {
      return NextResponse.json({ error: 'Token invalid' }, { status: 401, headers: noCacheHeaders });
    }

    const role = String(payload.role || '').toLowerCase();
    if (!['admin', 'staff'].includes(role)) {
      return NextResponse.json({ error: 'Akses ditolak' }, { status: 403, headers: noCacheHeaders });
    }

    const { searchParams } = new URL(request.url);
    const kategori = (searchParams.get('kategori') || 'all').toLowerCase(); // 'all' | 'putra' | 'putri'
    const semester = searchParams.get('semester') || '1';
    const tahunAjaran = searchParams.get('tahun_ajaran') || '2025/2026';
    const rawExpiry = searchParams.get('expiry') || '7';
    let days = parseInt(rawExpiry.replace(/[^0-9]/g, ''), 10);
    if (isNaN(days) || days < 1) days = 7;
    if (days > 90) days = 90;

    const expiryDuration = `${days}d`;
    const expiryDateObj = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    const expDateFormatted = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(expiryDateObj);
    const durationLabel = `${days} Hari`;

    // 1. Ambil akun staf (admin melihat semua staf; staf hanya dirinya sendiri)
    let staffQuery = `
      SELECT u.id, u.username, u.nama, COALESCE(u.nip, '-') as nip, COALESCE(u.asrama, '') as asrama,
             COALESCE(g.no_hp, '') as no_hp, COALESCE(g.foto, '') as foto
      FROM users u
      LEFT JOIN guru g ON (
        (u.nip IS NOT NULL AND u.nip != '' AND u.nip = g.nip)
        OR LOWER(TRIM(u.nama)) = LOWER(TRIM(g.nama))
      )
      WHERE u.role = 'staff'
    `;
    const staffParams: any[] = [];
    if (role === 'staff') {
      staffQuery += ' AND u.id = ?';
      staffParams.push(payload.userId);
    }
    staffQuery += ' ORDER BY u.nama ASC';

    const [rawStaffRows] = await pool.execute<RowDataPacket[]>(staffQuery, staffParams);

    // Deduplicate jika ada kecocokan ganda pada join guru
    const seenIds = new Set<number>();
    const staffRows: RowDataPacket[] = [];
    for (const r of rawStaffRows) {
      const id = Number(r.id);
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      staffRows.push(r);
    }

    if (staffRows.length === 0) {
      return NextResponse.json({
        success: true,
        data: [],
        semester,
        tahun_ajaran: tahunAjaran,
        total_staff: 0,
      }, { headers: noCacheHeaders });
    }

    // 2. Ambil seluruh kelas, jumlah santri, jumlah mapel, dan sel terisi
    const [kelasRows] = await pool.execute<RowDataPacket[]>(`
      SELECT kelas_id, nama_kelas FROM kelas_madin ORDER BY nama_kelas ASC
    `);
    const [muridCountRows] = await pool.execute<RowDataPacket[]>(`
      SELECT kelas_id, COUNT(DISTINCT murid_id) as total_santri FROM (
        SELECT murid_id, kelas_madin_id as kelas_id FROM murid WHERE kelas_madin_id IS NOT NULL
        UNION
        SELECT murid_id, kelas_madin_2_id as kelas_id FROM murid WHERE kelas_madin_2_id IS NOT NULL
      ) x
      GROUP BY kelas_id
    `);
    const santriPerKelas: Record<number, number> = {};
    muridCountRows.forEach(r => { santriPerKelas[Number(r.kelas_id)] = Number(r.total_santri || 0); });

    const [mapelCountRows] = await pool.execute<RowDataPacket[]>(`
      SELECT kelas_madin_id as kelas_id, COUNT(DISTINCT LOWER(TRIM(mata_pelajaran))) as total_mapel
      FROM jadwal_madin
      WHERE mata_pelajaran IS NOT NULL AND TRIM(mata_pelajaran) != ''
      GROUP BY kelas_madin_id
    `);
    const mapelPerKelas: Record<number, number> = {};
    mapelCountRows.forEach(r => { mapelPerKelas[Number(r.kelas_id)] = Number(r.total_mapel || 0); });

    const [filledRows] = await pool.execute<RowDataPacket[]>(`
      SELECT kelas_madin_id as kelas_id, COUNT(DISTINCT CONCAT(murid_id, '::', LOWER(TRIM(mata_pelajaran)))) as filled_cells
      FROM nilai_santri
      WHERE semester = ? AND tahun_ajaran = ?
        AND NOT ${residualZeroConditionSql()}
      GROUP BY kelas_madin_id
    `, [semester, tahunAjaran]);
    const filledPerKelas: Record<number, number> = {};
    filledRows.forEach(r => { filledPerKelas[Number(r.kelas_id)] = Number(r.filled_cells || 0); });

    // 3. Resolusi wilayah tiap staf & filter kategori jika dipilih
    const enriched = [];
    for (const s of staffRows) {
      const wilayah = await resolveStaffWilayah(
        Number(s.id),
        'staff',
        String(s.username || ''),
        String(s.asrama || '') || null
      );
      if (kategori === 'putra' && wilayah === 'putri') continue;
      if (kategori === 'putri' && wilayah === 'putra') continue;

      const effectiveFilterWilayah =
        kategori === 'putra' ? 'putra' : kategori === 'putri' ? 'putri' : wilayah;

      const scopedKelas = kelasRows.filter(k => isNamaKelasInWilayah(k.nama_kelas, effectiveFilterWilayah));
      let totalTargetCells = 0;
      let totalFilledCells = 0;
      let totalSantri = 0;
      let totalMapel = 0;
      const kelasSummary: string[] = [];

      for (const k of scopedKelas) {
        const kId = Number(k.kelas_id);
        const sCount = santriPerKelas[kId] || 0;
        const mCount = mapelPerKelas[kId] || 0;
        const target = sCount * mCount;
        const filled = Math.min(filledPerKelas[kId] || 0, target);
        totalSantri += sCount;
        totalMapel += mCount;
        totalTargetCells += target;
        totalFilledCells += filled;
        const pct = target > 0 ? Math.round((filled / target) * 100) : 0;
        kelasSummary.push(`• ${k.nama_kelas} (${pct}% · ${filled}/${target} sel)`);
      }

      const persentase = totalTargetCells > 0 ? Math.round((totalFilledCells / totalTargetCells) * 100) : 0;
      const wilayahLabel =
        effectiveFilterWilayah === 'putra'
          ? 'Putra'
          : effectiveFilterWilayah === 'putri'
            ? 'Putri'
            : 'Semua Kelas (Putra & Putri)';

      enriched.push({
        id: `staff_penilaian_${s.id}`,
        user_id: Number(s.id),
        username: s.username,
        nama: s.nama,
        nip: s.nip || '-',
        no_hp: s.no_hp || '',
        foto: s.foto || '',
        wilayah: effectiveFilterWilayah || 'semua',
        wilayah_label: wilayahLabel,
        total_kelas: scopedKelas.length,
        total_mapel: totalMapel,
        total_santri: totalSantri,
        total_filled_cells: totalFilledCells,
        total_target_cells: totalTargetCells,
        persentase_selesai: persentase,
        daftar_kelas_text: kelasSummary.slice(0, 12).join('\n') + (kelasSummary.length > 12 ? `\n• ...dan ${kelasSummary.length - 12} kelas lainnya` : ''),
      });
    }

    // 4. Buat short token batch untuk masing-masing staf
    const tokenItems = enriched.map(st => ({
      payload: {
        purpose: 'penilaian_input',
        role: 'staff',
        user_id: st.user_id,
        username: st.username,
        nama: st.nama,
        wilayah: st.wilayah,
        asrama: st.wilayah === 'semua' ? 'semua' : st.wilayah,
        semester,
        tahun_ajaran: tahunAjaran,
        duration_label: durationLabel,
        exp_date_formatted: expDateFormatted,
      },
      expiresIn: expiryDuration,
      type: 'penilaian_input_staff',
    }));

    let previewTokens: string[] = [];
    try {
      previewTokens = await createShortTokensBatch(tokenItems);
    } catch (err) {
      console.warn('Gagal membuat short token batch staf:', err);
      previewTokens = enriched.map(() => '');
    }

    const formattedData = enriched.map((st, idx) => ({
      ...st,
      preview_token: previewTokens[idx] || '',
      token_duration_label: durationLabel,
      token_exp_date: expDateFormatted,
      token_exp_timestamp: expiryDateObj.getTime(),
    }));

    return NextResponse.json({
      success: true,
      data: formattedData,
      semester,
      tahun_ajaran: tahunAjaran,
      total_staff: formattedData.length,
    }, { headers: noCacheHeaders });
  } catch (error: any) {
    console.error('Error in shortcut-staff route:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500, headers: noCacheHeaders });
  }
}
