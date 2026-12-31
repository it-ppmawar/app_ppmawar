import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { resolvePenilaianAuth } from '@/lib/auth/penilaianAuth';
import { ensurePenilaianDB } from '@/lib/ensurePenilaianDB';
import {
  calcNilaiAkhir,
  calcPredikat,
  isEmptyPredikat,
  isEmptyScoreVal,
  isResidualZeroScoreRow,
  parseClampedScore,
} from '@/lib/penilaian/calcNilai';
import { residualZeroConditionSql } from '@/lib/penilaian/nilaiSql';
import {
  canGuruModifyMapel,
  classifyMadinKelas,
  getEffectiveStaffWilayah,
  getGuruScope,
  getTeacherAlphaCode,
  isKelasInStaffWilayah,
  isNamaKelasInWilayah,
  normalizeMapelKey,
} from '@/lib/penilaian/penilaianRbac';
import { buildDateWhereClause, resolveSemesterDateRange } from '@/lib/penilaian/semesterPeriode';
import { getSemesterPeriodeConfig } from '@/lib/penilaian/semesterPeriodeServer';

export const dynamic = 'force-dynamic';

const noCacheHeaders = {
  'Cache-Control': 'no-store, max-age=0, must-revalidate',
  'Pragma': 'no-cache',
  'Expires': '0',
};

export async function GET(request: Request) {
  try {
    await ensurePenilaianDB();

    const auth = await resolvePenilaianAuth(request, {
      allowedRoles: ['admin', 'staff', 'guru'],
    });
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status, headers: noCacheHeaders });
    }

    const { role, guruId, userId, username, payload, isQuickToken } = auth;
    const { searchParams } = new URL(request.url);
    const reqKelasId = searchParams.get('kelas_id') || '';
    const semester = searchParams.get('semester') || '1';
    const tahunAjaran = searchParams.get('tahun_ajaran') || '2025/2026';

    const staffWilayah = await getEffectiveStaffWilayah({ role, userId, username, payload, isQuickToken });
    const guruScope = role === 'guru' && guruId ? await getGuruScope(guruId) : null;

    // 1. Ambil seluruh kelas dalam cakupan RBAC
    const [allKelasRows] = await pool.execute<RowDataPacket[]>(`
      SELECT k.kelas_id, k.nama_kelas, k.guru_id as wali_guru_id
      FROM kelas_madin k
      ORDER BY k.nama_kelas ASC
    `);

    const accessibleKelas = allKelasRows.filter(k => {
      const kId = Number(k.kelas_id);
      if (role === 'admin') return true;
      if (role === 'staff') return isNamaKelasInWilayah(k.nama_kelas, staffWilayah);
      if (role === 'guru') {
        if (!guruScope) return false;
        return guruScope.waliKelasIds.has(kId) || guruScope.taughtKelasIds.has(kId);
      }
      return false;
    });

    if (accessibleKelas.length === 0) {
      return NextResponse.json({
        success: true,
        kelas_list: [],
        selected_kelas: null,
        mapels: [],
        murids: [],
        cells: {},
        pengaturan_nilai: { batas_nilai_tuntas: 70, keterangan_tuntas: 'Tuntas', keterangan_bimbingan: 'Perlu Bimbingan' },
        permissions: { role, wilayah: staffWilayah, can_edit_any: false, can_edit_all: false, is_wali_kelas: false },
      }, { headers: noCacheHeaders });
    }

    // Ambil ringkasan jumlah santri & mapel per kelas + progres sel terisi untuk badge pemilih kelas
    const kelasIds = accessibleKelas.map(k => Number(k.kelas_id));
    const kPlaceholders = kelasIds.map(() => '?').join(',');

    const [muridCountRows] = await pool.execute<RowDataPacket[]>(`
      SELECT kelas_id, COUNT(DISTINCT murid_id) as total_santri FROM (
        SELECT murid_id, kelas_madin_id as kelas_id FROM murid WHERE kelas_madin_id IN (${kPlaceholders})
        UNION
        SELECT murid_id, kelas_madin_2_id as kelas_id FROM murid WHERE kelas_madin_2_id IN (${kPlaceholders})
      ) x
      GROUP BY kelas_id
    `, [...kelasIds, ...kelasIds]);
    const santriCountMap: Record<number, number> = {};
    muridCountRows.forEach(r => { santriCountMap[Number(r.kelas_id)] = Number(r.total_santri || 0); });

    const [mapelCountRows] = await pool.execute<RowDataPacket[]>(`
      SELECT kelas_madin_id as kelas_id, COUNT(DISTINCT LOWER(TRIM(mata_pelajaran))) as total_mapel
      FROM jadwal_madin
      WHERE kelas_madin_id IN (${kPlaceholders})
        AND mata_pelajaran IS NOT NULL AND TRIM(mata_pelajaran) != ''
      GROUP BY kelas_madin_id
    `, kelasIds);
    const mapelCountMap: Record<number, number> = {};
    mapelCountRows.forEach(r => { mapelCountMap[Number(r.kelas_id)] = Number(r.total_mapel || 0); });

    const [progressRows] = await pool.execute<RowDataPacket[]>(`
      SELECT kelas_madin_id as kelas_id, COUNT(DISTINCT CONCAT(murid_id, '::', LOWER(TRIM(mata_pelajaran)))) as filled_cells
      FROM nilai_santri
      WHERE kelas_madin_id IN (${kPlaceholders})
        AND semester = ? AND tahun_ajaran = ?
        AND NOT ${residualZeroConditionSql()}
      GROUP BY kelas_madin_id
    `, [...kelasIds, semester, tahunAjaran]);
    const filledCountMap: Record<number, number> = {};
    progressRows.forEach(r => { filledCountMap[Number(r.kelas_id)] = Number(r.filled_cells || 0); });

    const kelasList = accessibleKelas.map(k => {
      const kId = Number(k.kelas_id);
      const { gender, jenjang } = classifyMadinKelas(k.nama_kelas);
      const totalSantri = santriCountMap[kId] || 0;
      const totalMapel = mapelCountMap[kId] || 0;
      const totalTarget = totalSantri * totalMapel;
      const filledCells = filledCountMap[kId] || 0;
      const isWali = role === 'guru' && Boolean(guruScope?.waliKelasIds.has(kId));
      return {
        kelas_id: String(kId),
        nama_kelas: k.nama_kelas,
        gender,
        jenjang,
        total_santri: totalSantri,
        total_mapel: totalMapel,
        filled_cells: filledCells,
        total_target_cells: totalTarget,
        persentase: totalTarget > 0 ? Math.min(100, Math.round((filledCells / totalTarget) * 100)) : 0,
        is_wali_kelas: isWali,
        can_edit_all: role === 'admin' || role === 'staff' || isWali,
      };
    });

    // Tentukan kelas aktif
    const selectedKelasObj =
      kelasList.find(k => k.kelas_id === String(reqKelasId)) || kelasList[0];
    const selectedKelasId = Number(selectedKelasObj.kelas_id);

    // 2. Ambil daftar murid pada kelas aktif
    const [muridRows] = await pool.execute<RowDataPacket[]>(`
      SELECT m.murid_id, m.nama, COALESCE(m.nis, '') as nis, COALESCE(m.foto, '') as foto,
             COALESCE(km1.nama_kelas, km2.nama_kelas, '') as nama_kelas
      FROM murid m
      LEFT JOIN kelas_madin km1 ON m.kelas_madin_id = km1.kelas_id
      LEFT JOIN kelas_madin km2 ON m.kelas_madin_2_id = km2.kelas_id
      WHERE (m.kelas_madin_id = ? OR m.kelas_madin_2_id = ?)
      GROUP BY m.murid_id, m.nama, m.nis, m.foto, km1.nama_kelas, km2.nama_kelas
      ORDER BY m.nama ASC
    `, [selectedKelasId, selectedKelasId]);

    const muridIds = muridRows.map(m => Number(m.murid_id));
    const attendanceMap: Record<number, { persen: number; hadir: number; total: number }> = {};

    if (muridIds.length > 0) {
      try {
        const mPlaceholders = muridIds.map(() => '?').join(',');
        const periodeConfig = await getSemesterPeriodeConfig();
        const dateRange = resolveSemesterDateRange(semester, tahunAjaran, periodeConfig);
        const attDate = buildDateWhereClause('a.tanggal', dateRange);
        const [attRows] = await pool.execute<RowDataPacket[]>(`
          SELECT a.murid_id,
                 SUM(CASE WHEN LOWER(a.status) = 'hadir' THEN 1 ELSE 0 END) as hadir_count,
                 COUNT(*) as total_sesi
          FROM absensi a
          WHERE a.murid_id IN (${mPlaceholders})
            ${attDate.clause}
          GROUP BY a.murid_id
        `, [...muridIds, ...attDate.params]);
        attRows.forEach(r => {
          const hadir = Number(r.hadir_count || 0);
          const total = Number(r.total_sesi || 0);
          attendanceMap[Number(r.murid_id)] = {
            persen: total > 0 ? Math.round((hadir / total) * 100) : 100,
            hadir,
            total,
          };
        });
      } catch (attErr) {
        console.warn('Matrix attendance warning:', attErr);
      }
    }

    // 3. Ambil pengaturan KKM kelas aktif
    let pengaturanNilai = {
      batas_nilai_tuntas: 70,
      keterangan_tuntas: 'Tuntas',
      keterangan_bimbingan: 'Perlu Bimbingan',
    };
    try {
      const [pRows] = await pool.execute<RowDataPacket[]>(`
        SELECT batas_nilai_tuntas, keterangan_tuntas, keterangan_bimbingan
        FROM raport_pengaturan_nilai
        WHERE kelas_madin_id = ? AND semester = ? AND tahun_ajaran = ?
        LIMIT 1
      `, [selectedKelasId, semester, tahunAjaran]);
      if (pRows.length > 0) {
        const b = Number(pRows[0].batas_nilai_tuntas);
        pengaturanNilai = {
          batas_nilai_tuntas: Number.isFinite(b) ? Math.min(100, Math.max(0, b)) : 70,
          keterangan_tuntas: String(pRows[0].keterangan_tuntas || 'Tuntas'),
          keterangan_bimbingan: String(pRows[0].keterangan_bimbingan || 'Perlu Bimbingan'),
        };
      }
    } catch (_) {}

    // 4. Ambil peta guru untuk kode huruf alfabetis (konsisten dengan Tabel Jadwal)
    const [allGuruRows] = await pool.execute<RowDataPacket[]>(`
      SELECT guru_id, nama FROM guru ORDER BY nama ASC
    `);
    const teacherCodeMap: Record<number, string> = {};
    allGuruRows.forEach((g, idx) => {
      teacherCodeMap[Number(g.guru_id)] = getTeacherAlphaCode(idx + 1);
    });

    // 5. Ambil seluruh mata pelajaran dari jadwal_madin kelas aktif
    const [jadwalMapelRows] = await pool.execute<RowDataPacket[]>(`
      SELECT DISTINCT
        jm.mata_pelajaran,
        jm.guru_id,
        COALESCE(g.nama, '') as guru_nama,
        COALESCE(km.kitab, '') as kitab
      FROM jadwal_madin jm
      LEFT JOIN guru g ON jm.guru_id = g.guru_id
      LEFT JOIN kurikulum_madin km ON LOWER(TRIM(jm.mata_pelajaran)) = LOWER(TRIM(km.mata_pelajaran))
      WHERE jm.kelas_madin_id = ?
        AND jm.mata_pelajaran IS NOT NULL
        AND TRIM(jm.mata_pelajaran) != ''
      ORDER BY jm.mata_pelajaran ASC
    `, [selectedKelasId]);

    // 6. Ambil seluruh nilai tersimpan santri kelas ini (termasuk mapel khusus di luar jadwal)
    let scoreRows: RowDataPacket[] = [];
    if (muridIds.length > 0) {
      const mPlaceholders = muridIds.map(() => '?').join(',');
      const [sRows] = await pool.execute<RowDataPacket[]>(`
        SELECT murid_id, mata_pelajaran, kitab, nilai_harian, nilai_lisan, nilai_uts, nilai_uas, nilai_akhir, predikat, catatan
        FROM nilai_santri
        WHERE semester = ? AND tahun_ajaran = ?
          AND murid_id IN (${mPlaceholders})
          AND NOT ${residualZeroConditionSql()}
      `, [semester, tahunAjaran, ...muridIds]);
      scoreRows = sRows;
    }

    // Gabungkan daftar mapel dari jadwal + mapel khusus yang sudah punya nilai
    const mapelMap = new Map<string, {
      key: string;
      mata_pelajaran: string;
      kitab: string;
      guru_id: number | null;
      guru_nama: string;
      guru_code: string;
      can_edit: boolean;
      filled_count: number;
      total_santri: number;
    }>();

    const isWaliKelas = role === 'guru' && Boolean(guruScope?.waliKelasIds.has(selectedKelasId));
    const canEditAll = role === 'admin' || role === 'staff' || isWaliKelas;

    for (const r of jadwalMapelRows) {
      const name = String(r.mata_pelajaran || '').trim();
      const key = normalizeMapelKey(name);
      if (!key) continue;
      const gId = r.guru_id ? Number(r.guru_id) : null;
      const existing = mapelMap.get(key);
      const isTaughtByCurrentGuru =
        role === 'guru' && guruScope ? guruScope.taughtMapelSet.has(`${selectedKelasId}::${key}`) : false;
      const canEdit = canEditAll || isTaughtByCurrentGuru;

      if (!existing) {
        mapelMap.set(key, {
          key,
          mata_pelajaran: name,
          kitab: String(r.kitab || ''),
          guru_id: gId,
          guru_nama: String(r.guru_nama || ''),
          guru_code: gId ? (teacherCodeMap[gId] || '?') : '',
          can_edit: canEdit,
          filled_count: 0,
          total_santri: muridRows.length,
        });
      } else {
        if (!existing.kitab && r.kitab) existing.kitab = String(r.kitab);
        if (!existing.guru_nama && r.guru_nama) {
          existing.guru_id = gId;
          existing.guru_nama = String(r.guru_nama);
          existing.guru_code = gId ? (teacherCodeMap[gId] || '?') : '';
        }
        if (canEdit) existing.can_edit = true;
      }
    }

    // 7. Bangun cells mapel × murid
    const cells: Record<number, Record<string, {
      harian: string;
      lisan: string;
      uas: string;
      akhir: string;
      predikat: string;
      catatan: string;
    }>> = {};

    const filledPerMapel: Record<string, Set<number>> = {};

    for (const row of scoreRows) {
      const mId = Number(row.murid_id);
      const name = String(row.mata_pelajaran || '').trim();
      const key = normalizeMapelKey(name);
      if (!key) continue;

      if (!mapelMap.has(key)) {
        // Mapel khusus yang tidak terdaftar di jadwal_madin: guru non-wali boleh edit hanya jika bukan milik guru lain (tidak ada di jadwal)
        mapelMap.set(key, {
          key,
          mata_pelajaran: name,
          kitab: String(row.kitab || ''),
          guru_id: null,
          guru_nama: 'Mapel Khusus',
          guru_code: '*',
          can_edit: canEditAll || (role === 'guru' && Boolean(guruScope?.taughtKelasIds.has(selectedKelasId))),
          filled_count: 0,
          total_santri: muridRows.length,
        });
      }

      const h = !isEmptyScoreVal(row.nilai_harian) ? String(Number(row.nilai_harian)) : '';
      const l = !isEmptyScoreVal(row.nilai_lisan) ? String(Number(row.nilai_lisan)) : '';
      const uas = !isEmptyScoreVal(row.nilai_uas) ? String(Number(row.nilai_uas)) : '';
      let akhir = !isEmptyScoreVal(row.nilai_akhir) ? String(Number(row.nilai_akhir)) : '';
      let predikat = !isEmptyPredikat(row.predikat) ? String(row.predikat).trim().toUpperCase() : '';

      if (!akhir && (h || l || uas)) {
        const auto = calcNilaiAkhir({ harian: h, lisan: l, uas });
        if (auto !== null) {
          akhir = String(auto);
          predikat = auto === 0 ? 'E' : calcPredikat(auto);
        }
      } else if (akhir && !predikat) {
        const n = parseFloat(akhir);
        if (Number.isFinite(n)) predikat = n === 0 ? 'E' : calcPredikat(n);
      }

      if (!cells[mId]) cells[mId] = {};
      cells[mId][key] = {
        harian: h,
        lisan: l,
        uas,
        akhir,
        predikat: predikat || '',
        catatan: String(row.catatan || ''),
      };

      if (h !== '' || l !== '' || uas !== '' || akhir !== '') {
        if (!filledPerMapel[key]) filledPerMapel[key] = new Set();
        filledPerMapel[key].add(mId);
      }
    }

    const mapels = Array.from(mapelMap.values())
      .map(col => ({
        ...col,
        filled_count: filledPerMapel[col.key]?.size || 0,
      }))
      .sort((a, b) => a.mata_pelajaran.localeCompare(b.mata_pelajaran, 'id'));

    const murids = muridRows.map(m => {
      const att = attendanceMap[Number(m.murid_id)] || { persen: 100, hadir: 0, total: 0 };
      return {
        murid_id: Number(m.murid_id),
        nama: m.nama,
        nis: m.nis || '',
        foto: m.foto || '',
        nama_kelas: m.nama_kelas || selectedKelasObj.nama_kelas,
        kehadiran_persen: att.persen,
        kehadiran_hadir: att.hadir,
        kehadiran_total: att.total,
      };
    });

    const canEditAny = canEditAll || mapels.some(m => m.can_edit);

    return NextResponse.json({
      success: true,
      kelas_list: kelasList,
      selected_kelas: selectedKelasObj,
      mapels,
      murids,
      cells,
      pengaturan_nilai: pengaturanNilai,
      permissions: {
        role,
        wilayah: staffWilayah,
        can_edit_any: canEditAny,
        can_edit_all: canEditAll,
        is_wali_kelas: isWaliKelas,
      },
    }, { headers: noCacheHeaders });
  } catch (error: any) {
    console.error('Error in GET /api/penilaian/matrix:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500, headers: noCacheHeaders });
  }
}

export async function POST(request: Request) {
  try {
    await ensurePenilaianDB();

    const body = await request.json();
    const auth = await resolvePenilaianAuth(request, {
      bodyToken: body?.token,
      allowedRoles: ['admin', 'staff', 'guru'],
    });
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status, headers: noCacheHeaders });
    }

    const { role, guruId, userId, username, payload, isQuickToken } = auth;
    const { kelas_id, semester, tahun_ajaran, updates } = body;

    if (!kelas_id || !semester || !tahun_ajaran || !Array.isArray(updates)) {
      return NextResponse.json({ error: 'Data pembaruan matriks tidak lengkap.' }, { status: 400, headers: noCacheHeaders });
    }

    const kNum = Number(kelas_id);
    if (!Number.isFinite(kNum) || kNum <= 0) {
      return NextResponse.json({ error: 'ID kelas tidak valid.' }, { status: 400, headers: noCacheHeaders });
    }

    // RBAC Wilayah Staf
    if (role === 'staff') {
      const staffWilayah = await getEffectiveStaffWilayah({ role, userId, username, payload, isQuickToken });
      const allowedKelas = await isKelasInStaffWilayah(kNum, staffWilayah);
      if (!allowedKelas) {
        return NextResponse.json(
          { error: 'Anda tidak memiliki wewenang mengubah nilai di luar wilayah Anda.' },
          { status: 403, headers: noCacheHeaders }
        );
      }
    }

    // RBAC Guru
    const guruScope = role === 'guru' && guruId ? await getGuruScope(guruId) : null;
    if (role === 'guru' && (!guruId || !guruScope)) {
      return NextResponse.json({ error: 'Identitas pengajar tidak ditemukan.' }, { status: 403, headers: noCacheHeaders });
    }

    // Ambil daftar murid valid di kelas ini agar tidak bisa menyelipkan murid kelas lain
    const [validMuridRows] = await pool.execute<RowDataPacket[]>(
      'SELECT murid_id FROM murid WHERE kelas_madin_id = ? OR kelas_madin_2_id = ?',
      [kNum, kNum]
    );
    const validMuridSet = new Set(validMuridRows.map(r => Number(r.murid_id)));

    // Cache izin guru per mapel agar hemat query
    const guruMapelPermCache = new Map<string, boolean>();
    const checkGuruPerm = async (mapel: string): Promise<boolean> => {
      if (role !== 'guru' || !guruId || !guruScope) return true;
      const key = normalizeMapelKey(mapel);
      if (guruMapelPermCache.has(key)) return guruMapelPermCache.get(key)!;
      const allowed = await canGuruModifyMapel(guruId, kNum, mapel, guruScope);
      guruMapelPermCache.set(key, allowed);
      return allowed;
    };

    let savedCount = 0;
    let deletedCount = 0;
    let skippedUnauthorized = 0;

    for (const item of updates) {
      const mId = Number(item?.murid_id);
      const mapel = String(item?.mata_pelajaran || '').trim();
      if (!Number.isFinite(mId) || !validMuridSet.has(mId) || !mapel) continue;

      const allowed = await checkGuruPerm(mapel);
      if (!allowed) {
        skippedUnauthorized++;
        continue;
      }

      const harianRaw = item?.harian ?? item?.nilai_harian;
      const lisanRaw = item?.lisan ?? item?.nilai_lisan;
      const uasRaw = item?.uas ?? item?.nilai_uas;
      const akhirRaw = item?.akhir ?? item?.nilai_akhir;
      const catatanRaw = item?.catatan;
      const predikatRaw = item?.predikat;

      const isClearedOrEmpty =
        (
          isEmptyScoreVal(harianRaw) &&
          isEmptyScoreVal(lisanRaw) &&
          isEmptyScoreVal(uasRaw) &&
          isEmptyScoreVal(akhirRaw) &&
          isEmptyScoreVal(catatanRaw)
        ) ||
        isResidualZeroScoreRow({
          harian: harianRaw,
          lisan: lisanRaw,
          uas: uasRaw,
          akhir: akhirRaw,
          predikat: predikatRaw,
          catatan: catatanRaw,
        });

      if (isClearedOrEmpty) {
        const [delRes] = await pool.execute<any>(
          'DELETE FROM nilai_santri WHERE murid_id = ? AND mata_pelajaran = ? AND semester = ? AND tahun_ajaran = ?',
          [mId, mapel, semester, tahun_ajaran]
        );
        if (delRes?.affectedRows > 0) deletedCount++;
        continue;
      }

      const harian = !isEmptyScoreVal(harianRaw) ? parseClampedScore(harianRaw) : null;
      const lisan = !isEmptyScoreVal(lisanRaw) ? parseClampedScore(lisanRaw) : null;
      const uas = !isEmptyScoreVal(uasRaw) ? parseClampedScore(uasRaw) : null;

      let nilaiAkhir: number | null = null;
      if (!isEmptyScoreVal(akhirRaw)) {
        nilaiAkhir = parseClampedScore(akhirRaw);
      } else {
        nilaiAkhir = calcNilaiAkhir({ harian, lisan, uas });
      }

      const hasAnyComponent = harian !== null || lisan !== null || uas !== null || nilaiAkhir !== null;
      const predikat = !isEmptyPredikat(predikatRaw)
        ? String(predikatRaw).trim().toUpperCase()
        : (hasAnyComponent && nilaiAkhir !== null ? (nilaiAkhir === 0 ? 'E' : calcPredikat(nilaiAkhir)) : '-');

      await pool.execute(`
        INSERT INTO nilai_santri
          (murid_id, kelas_madin_id, mata_pelajaran, kitab, semester, tahun_ajaran, nilai_harian, nilai_lisan, nilai_uas, nilai_akhir, predikat, catatan, guru_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          kelas_madin_id = VALUES(kelas_madin_id),
          nilai_harian = VALUES(nilai_harian),
          nilai_lisan = VALUES(nilai_lisan),
          nilai_uas = VALUES(nilai_uas),
          nilai_akhir = VALUES(nilai_akhir),
          predikat = VALUES(predikat),
          catatan = VALUES(catatan),
          guru_id = VALUES(guru_id),
          updated_at = CURRENT_TIMESTAMP
      `, [
        mId,
        kNum,
        mapel,
        item?.kitab || null,
        semester,
        tahun_ajaran,
        harian,
        lisan,
        uas,
        nilaiAkhir,
        predikat,
        catatanRaw ? String(catatanRaw).trim() : null,
        guruId || userId || null,
      ]);
      savedCount++;
    }

    if (savedCount === 0 && deletedCount === 0 && skippedUnauthorized > 0) {
      return NextResponse.json(
        { error: 'Semua sel yang dikirim tidak termasuk wewenang mata pelajaran Anda.' },
        { status: 403, headers: noCacheHeaders }
      );
    }

    const parts: string[] = [];
    if (savedCount > 0) parts.push(`menyimpan ${savedCount} sel nilai`);
    if (deletedCount > 0) parts.push(`menghapus ${deletedCount} nilai kosong`);
    if (skippedUnauthorized > 0) parts.push(`melewati ${skippedUnauthorized} sel read-only`);

    return NextResponse.json({
      success: true,
      savedCount,
      deletedCount,
      skippedUnauthorized,
      message: parts.length > 0 ? `Berhasil ${parts.join(', ')}.` : 'Tidak ada perubahan nilai untuk disimpan.',
    }, { headers: noCacheHeaders });
  } catch (error: any) {
    console.error('Error in POST /api/penilaian/matrix:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500, headers: noCacheHeaders });
  }
}
