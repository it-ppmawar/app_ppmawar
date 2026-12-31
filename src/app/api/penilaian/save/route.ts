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

import {
  canGuruModifyMapel,
  getEffectiveStaffWilayah,
  getGuruScope,
  isKelasInStaffWilayah,
  isMuridInStaffWilayah,
} from '@/lib/penilaian/penilaianRbac';

export const dynamic = 'force-dynamic';

const isEmptyVal = isEmptyScoreVal;

export async function POST(request: Request) {
  try {
    await ensurePenilaianDB();

    const body = await request.json();
    const auth = await resolvePenilaianAuth(request, {
      bodyToken: body?.token,
      allowedRoles: ['admin', 'staff', 'guru'],
    });
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { role, guruId, userId, username, payload, isQuickToken } = auth;
    const { kelas_id, mata_pelajaran, kitab, semester, tahun_ajaran, kurikulum_id, scores } = body;

    if (!kelas_id || !mata_pelajaran || !semester || !tahun_ajaran || !Array.isArray(scores)) {
      return NextResponse.json({ error: 'Data penilaian tidak lengkap' }, { status: 400 });
    }

    if (mata_pelajaran === 'SEMUA' || mata_pelajaran === 'Semua Mapel') {
      return NextResponse.json({ error: 'Silakan pilih salah satu mata pelajaran spesifik untuk menyimpan nilai.' }, { status: 400 });
    }

    const staffWilayah = await getEffectiveStaffWilayah({ role, userId, username, payload, isQuickToken });
    if (role === 'staff' && kelas_id !== 'SEMUA' && kelas_id !== 'all') {
      const allowedWilayah = await isKelasInStaffWilayah(Number(kelas_id), staffWilayah);
      if (!allowedWilayah) {
        return NextResponse.json({ error: 'Anda tidak memiliki wewenang menginput nilai di luar wilayah Anda.' }, { status: 403 });
      }
    }

    const guruScope = role === 'guru' && guruId ? await getGuruScope(guruId) : null;

    // RBAC: Jika guru menyimpan untuk kelas tertentu, pastikan ia mengampu mapel atau wali kelas tersebut
    if (role === 'guru') {
      if (!guruId || !guruScope) {
        return NextResponse.json({ error: 'Identitas pengajar tidak ditemukan.' }, { status: 403 });
      }
      if (kelas_id !== 'SEMUA' && kelas_id !== 'all') {
        const kNum = Number(kelas_id);
        const allowed = await canGuruModifyMapel(guruId, kNum, mata_pelajaran, guruScope);
        if (!allowed) {
          return NextResponse.json({ error: 'Anda tidak memiliki wewenang menginput nilai pada kelas atau mata pelajaran ini.' }, { status: 403 });
        }
      }
    }

    let savedCount = 0;
    let deletedCount = 0;

    // Preload santri yang sudah memiliki baris nilai untuk mapel/periode ini agar pengosongan form benar-benar menghapus baris DB
    const submittedMuridIds = Array.from(
      new Set(
        scores
          .map((item: any) => Number(item?.murid_id))
          .filter((id: number) => Number.isFinite(id) && id > 0)
      )
    );
    const existingMuridIds = new Set<number>();
    if (submittedMuridIds.length > 0) {
      const placeholders = submittedMuridIds.map(() => '?').join(',');
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        `SELECT murid_id FROM nilai_santri
         WHERE mata_pelajaran = ? AND semester = ? AND tahun_ajaran = ? AND murid_id IN (${placeholders})`,
        [mata_pelajaran, semester, tahun_ajaran, ...submittedMuridIds]
      );
      existingRows.forEach(r => existingMuridIds.add(Number(r.murid_id)));
    }

    const verifyAllKelasGuruPermission = async (muridId: number, kelasMadinId: any): Promise<boolean> => {
      if (role !== 'guru' || !guruId || !guruScope || (kelas_id !== 'SEMUA' && kelas_id !== 'all')) {
        return true;
      }
      let resolvedKId = kelasMadinId ? Number(kelasMadinId) : null;
      if (!resolvedKId) {
        const [mRows] = await pool.execute<RowDataPacket[]>(
          'SELECT kelas_madin_id, kelas_madin_2_id FROM murid WHERE murid_id = ? LIMIT 1',
          [muridId]
        );
        if (mRows.length > 0) {
          const k1 = Number(mRows[0].kelas_madin_id || 0);
          const k2 = Number(mRows[0].kelas_madin_2_id || 0);
          if (k1 && (guruScope.waliKelasIds.has(k1) || guruScope.taughtKelasIds.has(k1))) resolvedKId = k1;
          else if (k2 && (guruScope.waliKelasIds.has(k2) || guruScope.taughtKelasIds.has(k2))) resolvedKId = k2;
        }
      }
      return canGuruModifyMapel(guruId, resolvedKId, mata_pelajaran, guruScope);
    };

    // Upsert setiap nilai dengan dukungan manual override & pembersihan nilai yang dikosongkan guru
    for (const item of scores) {
      if (!item.murid_id) continue;
      const mId = Number(item.murid_id);

      const isClearedOrEmpty =
        (
          isEmptyVal(item.nilai_harian) &&
          isEmptyVal(item.nilai_lisan) &&
          isEmptyVal(item.nilai_uts) &&
          isEmptyVal(item.nilai_uas) &&
          isEmptyVal(item.nilai_akhir) &&
          isEmptyVal(item.catatan)
        ) ||
        isResidualZeroScoreRow(item);

      if (isClearedOrEmpty) {
        if (existingMuridIds.has(mId)) {
          if (role === 'staff') {
            const allowedStaff = await isMuridInStaffWilayah(mId, staffWilayah);
            if (!allowedStaff) {
              return NextResponse.json({ error: 'Anda tidak memiliki wewenang menghapus nilai di luar wilayah Anda.' }, { status: 403 });
            }
          }
          const allowed = await verifyAllKelasGuruPermission(mId, item.kelas_madin_id);
          if (!allowed) {
            return NextResponse.json({ error: 'Anda tidak memiliki wewenang menghapus nilai pada kelas/mapel santri ini.' }, { status: 403 });
          }
          await pool.execute(
            'DELETE FROM nilai_santri WHERE murid_id = ? AND mata_pelajaran = ? AND semester = ? AND tahun_ajaran = ?',
            [mId, mata_pelajaran, semester, tahun_ajaran]
          );
          deletedCount++;
        }
        continue;
      }

      const harian = !isEmptyVal(item.nilai_harian) ? parseClampedScore(item.nilai_harian) : null;
      const hasLisanProp = item.nilai_lisan !== undefined;
      const hasUtsProp = item.nilai_uts !== undefined;
      const lisan = hasLisanProp && !isEmptyVal(item.nilai_lisan) ? parseClampedScore(item.nilai_lisan) : null;
      const uts = hasUtsProp && !isEmptyVal(item.nilai_uts) ? parseClampedScore(item.nilai_uts) : null;
      const uas = !isEmptyVal(item.nilai_uas) ? parseClampedScore(item.nilai_uas) : null;

      // Fleksibilitas: Jika nilai_akhir diubah manual, gunakan nilai manual tersebut.
      // Jika tidak, hitung rata-rata seimbang komponen aktif (Harian, Lisan, UAS — tanpa UTS).
      let nilaiAkhir: number | null = null;
      if (!isEmptyVal(item.nilai_akhir)) {
        nilaiAkhir = parseClampedScore(item.nilai_akhir);
      } else {
        nilaiAkhir = calcNilaiAkhir({
          harian: item.nilai_harian,
          lisan: item.nilai_lisan,
          uas: item.nilai_uas,
        });
      }

      const hasAnyComponent = harian !== null || lisan !== null || uas !== null || nilaiAkhir !== null;
      const predikat = !isEmptyPredikat(item.predikat)
        ? String(item.predikat).trim().toUpperCase()
        : (hasAnyComponent && nilaiAkhir !== null ? (nilaiAkhir === 0 ? 'E' : calcPredikat(nilaiAkhir)) : '-');

      const targetKelasId = (kelas_id === 'SEMUA' || kelas_id === 'all')
        ? (item.kelas_madin_id || null)
        : kelas_id;

      // RBAC wilayah staf saat kelas_id === 'SEMUA'
      if (role === 'staff' && (kelas_id === 'SEMUA' || kelas_id === 'all')) {
        const allowedStaff = await isMuridInStaffWilayah(mId, staffWilayah);
        if (!allowedStaff) {
          return NextResponse.json({ error: 'Anda tidak memiliki wewenang menginput nilai di luar wilayah Anda.' }, { status: 403 });
        }
      }

      // RBAC tambahan saat kelas_id === 'SEMUA'
      const allowed = await verifyAllKelasGuruPermission(mId, targetKelasId);
      if (!allowed) {
        return NextResponse.json({ error: 'Anda tidak memiliki wewenang menginput nilai pada kelas/mapel santri ini.' }, { status: 403 });
      }

      await pool.execute(`
        INSERT INTO nilai_santri 
          (murid_id, kelas_madin_id, kurikulum_id, mata_pelajaran, kitab, semester, tahun_ajaran, nilai_harian, nilai_lisan, nilai_uts, nilai_uas, nilai_akhir, predikat, catatan, guru_id)
        VALUES (?, COALESCE(?, (SELECT kelas_madin_id FROM murid WHERE murid_id = ? LIMIT 1)), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          kelas_madin_id = VALUES(kelas_madin_id),
          kurikulum_id = VALUES(kurikulum_id),
          kitab = VALUES(kitab),
          nilai_harian = VALUES(nilai_harian),
          nilai_lisan = VALUES(nilai_lisan),
          nilai_uts = COALESCE(VALUES(nilai_uts), nilai_uts),
          nilai_uas = VALUES(nilai_uas),
          nilai_akhir = VALUES(nilai_akhir),
          predikat = VALUES(predikat),
          catatan = VALUES(catatan),
          guru_id = VALUES(guru_id),
          updated_at = CURRENT_TIMESTAMP
      `, [
        item.murid_id,
        targetKelasId,
        item.murid_id,
        kurikulum_id || null,
        mata_pelajaran,
        kitab || null,
        semester,
        tahun_ajaran,
        harian,
        lisan,
        uts,
        uas,
        nilaiAkhir,
        predikat,
        item.catatan || null,
        guruId || userId || null
      ]);
      savedCount++;
    }

    let message = 'Tidak ada perubahan nilai yang terisi untuk disimpan.';
    if (savedCount > 0 && deletedCount > 0) {
      message = `Berhasil menyimpan nilai untuk ${savedCount} santri dan membersihkan ${deletedCount} data nilai kosong.`;
    } else if (savedCount > 0) {
      message = `Berhasil menyimpan nilai untuk ${savedCount} santri.`;
    } else if (deletedCount > 0) {
      message = `Berhasil membersihkan/mengosongkan nilai untuk ${deletedCount} santri.`;
    }

    return NextResponse.json({
      success: true,
      savedCount,
      deletedCount,
      message,
    });
  } catch (error: any) {
    console.error('Error in /api/penilaian/save:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    await ensurePenilaianDB();

    const auth = await resolvePenilaianAuth(request, {
      allowedRoles: ['admin', 'staff', 'guru'],
    });
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { role, guruId, userId, username, payload, isQuickToken } = auth;
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const muridId = searchParams.get('murid_id');
    const mapel = searchParams.get('mapel');
    const semester = searchParams.get('semester') || '1';
    const tahunAjaran = searchParams.get('tahun_ajaran') || '2025/2026';

    const staffWilayah = await getEffectiveStaffWilayah({ role, userId, username, payload, isQuickToken });
    const guruScope = role === 'guru' && guruId ? await getGuruScope(guruId) : null;
    if (role === 'guru' && (!guruId || !guruScope)) {
      return NextResponse.json({ error: 'Identitas pengajar tidak ditemukan.' }, { status: 403 });
    }

    if (id) {
      if (role === 'staff' && staffWilayah) {
        const [sRows] = await pool.execute<RowDataPacket[]>(
          'SELECT kelas_madin_id, murid_id FROM nilai_santri WHERE id = ? LIMIT 1',
          [id]
        );
        if (sRows.length > 0) {
          const ok = (sRows[0].kelas_madin_id && await isKelasInStaffWilayah(Number(sRows[0].kelas_madin_id), staffWilayah))
            || await isMuridInStaffWilayah(Number(sRows[0].murid_id), staffWilayah);
          if (!ok) {
            return NextResponse.json({ error: 'Anda tidak memiliki wewenang menghapus nilai di luar wilayah Anda.' }, { status: 403 });
          }
        }
      }
      if (role === 'guru' && guruId && guruScope) {
        const [rows] = await pool.execute<RowDataPacket[]>(
          'SELECT id, kelas_madin_id, mata_pelajaran FROM nilai_santri WHERE id = ? LIMIT 1',
          [id]
        );
        if (rows.length > 0) {
          const allowed = await canGuruModifyMapel(guruId, Number(rows[0].kelas_madin_id || 0), rows[0].mata_pelajaran, guruScope);
          if (!allowed) {
            return NextResponse.json({ error: 'Anda tidak memiliki wewenang menghapus nilai mata pelajaran ini.' }, { status: 403 });
          }
        }
      }
      await pool.execute('DELETE FROM nilai_santri WHERE id = ?', [id]);
      return NextResponse.json({ success: true, message: 'Nilai berhasil dihapus' });
    }

    if (!muridId) {
      return NextResponse.json({ error: 'Parameter murid_id atau id diperlukan' }, { status: 400 });
    }

    if (role === 'staff' && staffWilayah) {
      const ok = await isMuridInStaffWilayah(Number(muridId), staffWilayah);
      if (!ok) {
        return NextResponse.json({ error: 'Anda tidak memiliki wewenang menghapus nilai santri di luar wilayah Anda.' }, { status: 403 });
      }
    }

    let muridKelasIds: number[] = [];
    if (role === 'guru' && guruId && guruScope) {
      const [mRows] = await pool.execute<RowDataPacket[]>(
        'SELECT kelas_madin_id, kelas_madin_2_id FROM murid WHERE murid_id = ? LIMIT 1',
        [muridId]
      );
      if (mRows.length === 0) {
        return NextResponse.json({ error: 'Santri tidak ditemukan' }, { status: 404 });
      }
      muridKelasIds = [Number(mRows[0].kelas_madin_id || 0), Number(mRows[0].kelas_madin_2_id || 0)].filter(Boolean);
    }

    if (mapel && mapel !== 'SEMUA' && mapel !== 'Semua Mapel') {
      if (role === 'guru' && guruId && guruScope) {
        let allowed = false;
        for (const kId of muridKelasIds) {
          if (await canGuruModifyMapel(guruId, kId, mapel, guruScope)) {
            allowed = true;
            break;
          }
        }
        if (!allowed) {
          return NextResponse.json({ error: 'Anda tidak memiliki wewenang menghapus nilai mata pelajaran ini.' }, { status: 403 });
        }
      }

      await pool.execute(
        'DELETE FROM nilai_santri WHERE murid_id = ? AND mata_pelajaran = ? AND semester = ? AND tahun_ajaran = ?',
        [muridId, mapel, semester, tahunAjaran]
      );
      return NextResponse.json({ success: true, message: `Nilai mapel ${mapel} berhasil dihapus` });
    } else {
      if (role === 'guru' && guruId && guruScope) {
        const isWali = muridKelasIds.some(kId => guruScope.waliKelasIds.has(kId));
        if (!isWali) {
          return NextResponse.json(
            { error: 'Hanya Wali Kelas atau Admin yang dapat menghapus seluruh nilai santri sekaligus.' },
            { status: 403 }
          );
        }
      }
      // Hapus seluruh nilai santri tersebut untuk semester & tahun ajaran ini
      await pool.execute(
        'DELETE FROM nilai_santri WHERE murid_id = ? AND semester = ? AND tahun_ajaran = ?',
        [muridId, semester, tahunAjaran]
      );
      return NextResponse.json({ success: true, message: 'Seluruh nilai santri pada semester ini berhasil dihapus/direset' });
    }
  } catch (error: any) {
    console.error('Error in DELETE /api/penilaian/save:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
