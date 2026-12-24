import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Token invalid' }, { status: 401 });

    const { role, guruId, muridId, userId, username } = payload;
    const tokenAsrama = payload.namaAsrama || null;

    const { resolveAsrama, resolveStaffWilayah } = await import('@/lib/auth/resolveAsrama');
    const namaAsrama = await resolveAsrama(userId, role, username || '', tokenAsrama);

    let whereClauseMadin = '1=1';
    let whereClauseQuran = '1=1';
    let whereClauseKegiatan = '1=1';
    let paramsMadin: any[] = [];
    let paramsQuran: any[] = [];
    let paramsKegiatan: any[] = [];

    if (role === 'guru') {
      if (guruId) {
        whereClauseMadin = 'j.guru_id = ?';
        whereClauseQuran = 'j.guru_id = ?';
        whereClauseKegiatan = 'j.guru_id = ?';
        paramsMadin = [guruId];
        paramsQuran = [guruId];
        paramsKegiatan = [guruId];
      } else {
        whereClauseMadin = '0=1';
        whereClauseQuran = '0=1';
        whereClauseKegiatan = '0=1';
      }
    } else if (role === 'staff') {
      // Staff putra/putri: filter berdasarkan wilayah dengan rumus baku terpusat
      const { getStaffWilayahDetails } = await import('@/lib/auth/resolveAsrama');
      const wilayah = await resolveStaffWilayah(userId, role, username || '', tokenAsrama);
      const details = getStaffWilayahDetails(wilayah);
      if (details.isRestricted) {
        whereClauseMadin = `LOWER(k.nama_kelas) LIKE '%${details.kelasKeyword}%'`;
        whereClauseQuran = `LOWER(k.nama_kelas) LIKE '%${details.kelasKeyword}%'`;
        whereClauseKegiatan = details.kamarCondition;
      }
      // wilayah === null: staff umum — tidak ada filter (lihat semua)
    } else if (role === 'pengurus_asrama' || role === 'pengasuh') {
      if (namaAsrama) {
          // Jadwal Madin: kelas yang ada santri dari asrama ini
          whereClauseMadin = `j.kelas_madin_id IN (
            SELECT DISTINCT m.kelas_madin_id FROM murid m
            JOIN kamar km ON m.kamar_id = km.kamar_id
            WHERE km.nama_asrama = ? AND m.kelas_madin_id IS NOT NULL
          )`;
          // Jadwal Quran: kelas yang ada santri dari asrama ini OR nama_kelas mengandung nama asrama
          whereClauseQuran = `(
            j.kelas_quran_id IN (
              SELECT DISTINCT m.kelas_quran_id FROM murid m
              JOIN kamar km ON m.kamar_id = km.kamar_id
              WHERE km.nama_asrama = ? AND m.kelas_quran_id IS NOT NULL
            )
            OR
            j.kelas_quran_id IN (
              SELECT id FROM kelas_quran WHERE nama_kelas LIKE ?
            )
          )`;
          paramsMadin = [namaAsrama];
          paramsQuran = [namaAsrama, `%${namaAsrama}%`];
        // Kegiatan: kamar yang masuk asrama ini
        whereClauseKegiatan = `j.kamar_id IN (
          SELECT kamar_id FROM kamar WHERE nama_asrama = ?
        )`;
        paramsKegiatan = [namaAsrama];
      } else {
        whereClauseMadin = '0=1';
        whereClauseQuran = '0=1';
        whereClauseKegiatan = '0=1';
      }
    } else if (role !== 'admin' && role !== 'staff') {
      // Wali murid
      if (muridId) {
        whereClauseMadin = 'j.kelas_madin_id = (SELECT kelas_madin_id FROM murid WHERE murid_id = ? LIMIT 1)';
        whereClauseQuran = 'j.kelas_quran_id = (SELECT kelas_quran_id FROM murid WHERE murid_id = ? LIMIT 1)';
        whereClauseKegiatan = 'j.kamar_id = (SELECT kamar_id FROM murid WHERE murid_id = ? LIMIT 1)';
        paramsMadin = [muridId];
        paramsQuran = [muridId];
        paramsKegiatan = [muridId];
      } else {
        whereClauseMadin = '0=1';
        whereClauseQuran = '0=1';
        whereClauseKegiatan = '0=1';
      }
    }

    const [jadwalMadin] = await pool.execute<RowDataPacket[]>(
      `SELECT j.jadwal_id as id, j.hari, j.jam_mulai, j.jam_selesai, j.mata_pelajaran as kegiatan, 
              k.nama_kelas as tempat, j.kelas_madin_id as tempat_id, g.nama as guru, j.guru_id, 'madin' as tipe
       FROM jadwal_madin j
       LEFT JOIN kelas_madin k ON j.kelas_madin_id = k.kelas_id
       LEFT JOIN guru g ON j.guru_id = g.guru_id
       WHERE ${whereClauseMadin}
       ORDER BY j.hari, j.jam_mulai`,
       paramsMadin
    );

    const [jadwalQuran] = await pool.execute<RowDataPacket[]>(
      `SELECT j.id, j.hari, j.jam_mulai, j.jam_selesai, j.mata_pelajaran as kegiatan, 
              k.nama_kelas as tempat, j.kelas_quran_id as tempat_id, g.nama as guru, j.guru_id, 'quran' as tipe
       FROM jadwal_quran j
       LEFT JOIN kelas_quran k ON j.kelas_quran_id = k.id
       LEFT JOIN guru g ON j.guru_id = g.guru_id
       WHERE ${whereClauseQuran}
       ORDER BY j.hari, j.jam_mulai`,
       paramsQuran
    );

    const [jadwalKegiatan] = await pool.execute<RowDataPacket[]>(
      `SELECT j.kegiatan_id as id, j.hari, j.jam_mulai, j.jam_selesai, j.nama_kegiatan as kegiatan, 
              k.nama_kamar as tempat, j.kamar_id as tempat_id, g.nama as guru, j.guru_id, 'kegiatan' as tipe
       FROM jadwal_kegiatan j
       LEFT JOIN kamar k ON j.kamar_id = k.kamar_id
       LEFT JOIN guru g ON j.guru_id = g.guru_id
       WHERE ${whereClauseKegiatan}
       ORDER BY j.hari, j.jam_mulai`,
       paramsKegiatan
    );

    const allJadwal = [...jadwalMadin, ...jadwalQuran, ...jadwalKegiatan];

    // Lampirkan metadata periode aktif (override jam / status libur) dan jadwal Hijriyah hari ini
    let activePeriode: any = null;
    let hijriyahToday: any[] = [];
    let hijriNow: any = null;
    try {
      const { resolveEffectiveSchedules } = await import('@/lib/jadwal/resolveEffectiveSchedules');
      const eff = await resolveEffectiveSchedules({ includeDisabledReguler: true });
      activePeriode = eff.activePeriode;
      hijriNow = eff.hijriNow;

      const ovLookup = new Map<string, any>();
      for (const s of [...eff.madin, ...eff.quran, ...eff.kegiatan]) {
        ovLookup.set(`${s.tipe}_${s.jadwal_id}`, s);
      }

      for (const j of allJadwal as any[]) {
        const keyTipe = j.tipe === 'kegiatan' ? 'kegiatan' : j.tipe;
        const matched = ovLookup.get(`${keyTipe}_${j.id}`);
        if (matched && (matched.is_override || matched.is_libur)) {
          j.jam_mulai_asli = j.jam_mulai;
          j.jam_selesai_asli = j.jam_selesai;
          j.jam_mulai = matched.jam_mulai;
          j.jam_selesai = matched.jam_selesai;
          j.is_libur = matched.is_libur;
          j.is_override = matched.is_override;
          j.periode_nama = matched.periode_nama;
          j.override_keterangan = matched.override_keterangan;
        }
      }

      hijriyahToday = eff.hijriyah
        .filter((h) => (role === 'guru' ? !guruId || h.guru_id === Number(guruId) || h.target_tipe === 'guru_only' : true))
        .map((h) => ({
          id: h.jadwal_id,
          hari: h.hari,
          jam_mulai: h.jam_mulai,
          jam_selesai: h.jam_selesai,
          kegiatan: h.nama_kegiatan,
          tempat: h.target_label,
          tempat_id: h.target_id || 0,
          guru: h.guru_nama,
          guru_id: h.guru_id,
          tipe: 'hijriyah',
          hijri_label: h.hijri_slot.formattedMalamLatin,
        }));
    } catch (effErr) {
      console.warn('Skip overlay jadwal hijriyah pada GET /api/jadwal:', effErr);
    }

    return NextResponse.json({
      success: true,
      data: allJadwal,
      hijriyah: hijriyahToday,
      activePeriode,
      hijriNow,
    });
  } catch (error: any) {
    console.error('Error API Jadwal:', error.message);
    return NextResponse.json({ error: 'Server error: ' + error.message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { role } = payload;
    // Ambil body lebih awal untuk cek tipe
    const body = await request.json();
    const { ids, tipe, hari, jam_mulai, jam_selesai, kegiatan, tempat_id, guru_id } = body;

    // Hanya admin/staff yang boleh mengedit jadwal
    if (role !== 'admin' && role !== 'staff') {
      return NextResponse.json({ error: 'Forbidden: Hanya admin/staff yang dapat mengedit jadwal' }, { status: 403 });
    }
    
    if (!ids || !Array.isArray(ids) || ids.length === 0 || !tipe) {
      return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
    }

    let query = '';
    let params: any[] = [];
    let updates: string[] = [];

    if (hari) { updates.push('hari = ?'); params.push(hari); }
    if (jam_mulai) { updates.push('jam_mulai = ?'); params.push(jam_mulai); }
    if (jam_selesai) { updates.push('jam_selesai = ?'); params.push(jam_selesai); }
    
    if (tipe === 'madin') {
      if (kegiatan) { updates.push('mata_pelajaran = ?'); params.push(kegiatan); }
      if (tempat_id) { updates.push('kelas_madin_id = ?'); params.push(tempat_id); }
      if (guru_id) { updates.push('guru_id = ?'); params.push(guru_id); }
      query = `UPDATE jadwal_madin SET ${updates.join(', ')} WHERE jadwal_id IN (${ids.map(() => '?').join(',')})`;
    } else if (tipe === 'quran') {
      if (kegiatan) { updates.push('mata_pelajaran = ?'); params.push(kegiatan); }
      if (tempat_id) { updates.push('kelas_quran_id = ?'); params.push(tempat_id); }
      if (guru_id) { updates.push('guru_id = ?'); params.push(guru_id); }
      query = `UPDATE jadwal_quran SET ${updates.join(', ')} WHERE id IN (${ids.map(() => '?').join(',')})`;
    } else if (tipe === 'kegiatan') {
      if (kegiatan) { updates.push('nama_kegiatan = ?'); params.push(kegiatan); }
      if (tempat_id) { updates.push('kamar_id = ?'); params.push(tempat_id); }
      if (guru_id) { updates.push('guru_id = ?'); params.push(guru_id); }
      query = `UPDATE jadwal_kegiatan SET ${updates.join(', ')} WHERE kegiatan_id IN (${ids.map(() => '?').join(',')})`;
    }

    if (updates.length > 0) {
      params.push(...ids);
      await pool.execute(query, params);
      const { bumpBellScheduleVersion } = await import('@/lib/panggilan/ensurePanggilanRutinDB');
      await bumpBellScheduleVersion().catch(() => {});
    }

    return NextResponse.json({ success: true, message: 'Jadwal berhasil diperbarui' });
  } catch (error: any) {
    return NextResponse.json({ error: 'Server error: ' + error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload || (payload.role !== 'admin' && payload.role !== 'staff')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();
    const { tipe, hari, jam_mulai, jam_selesai, kegiatan, tempat_id, guru_id } = body;
    
    if (!tipe || !hari || !jam_mulai || !jam_selesai || !kegiatan || !tempat_id) {
      return NextResponse.json({ error: 'Data tidak lengkap' }, { status: 400 });
    }

    const hariList: string[] = Array.isArray(hari) ? hari : [hari];
    if (hariList.length === 0) {
      return NextResponse.json({ error: 'Pilih minimal satu hari' }, { status: 400 });
    }

    for (const h of hariList) {
      if (tipe === 'madin') {
        await pool.execute(
          `INSERT INTO jadwal_madin (hari, jam_mulai, jam_selesai, mata_pelajaran, kelas_madin_id, guru_id) VALUES (?, ?, ?, ?, ?, ?)`,
          [h, jam_mulai, jam_selesai, kegiatan, tempat_id, guru_id || null]
        );
      } else if (tipe === 'quran') {
        await pool.execute(
          `INSERT INTO jadwal_quran (hari, jam_mulai, jam_selesai, mata_pelajaran, kelas_quran_id, guru_id) VALUES (?, ?, ?, ?, ?, ?)`,
          [h, jam_mulai, jam_selesai, kegiatan, tempat_id, guru_id || null]
        );
      } else if (tipe === 'kegiatan') {
        await pool.execute(
          `INSERT INTO jadwal_kegiatan (hari, jam_mulai, jam_selesai, nama_kegiatan, kamar_id, guru_id) VALUES (?, ?, ?, ?, ?, ?)`,
          [h, jam_mulai, jam_selesai, kegiatan, tempat_id, guru_id || null]
        );
      }
    }

    const { bumpBellScheduleVersion } = await import('@/lib/panggilan/ensurePanggilanRutinDB');
    await bumpBellScheduleVersion().catch(() => {});

    return NextResponse.json({
      success: true,
      message: hariList.length > 1
        ? `${hariList.length} jadwal (${hariList.join(', ')}) berhasil ditambahkan`
        : 'Jadwal berhasil ditambahkan'
    });
  } catch (error: any) {
    return NextResponse.json({ error: 'Server error: ' + error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload || (payload.role !== 'admin' && payload.role !== 'staff')) {
      return NextResponse.json({ error: 'Forbidden: Hanya admin/staff yang dapat menghapus jadwal' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const tipe = searchParams.get('tipe');

    if (!id || !tipe) {
      return NextResponse.json({ error: 'ID dan tipe jadwal harus disertakan' }, { status: 400 });
    }

    let query = '';
    if (tipe === 'madin') {
      query = `DELETE FROM jadwal_madin WHERE jadwal_id = ?`;
    } else if (tipe === 'quran') {
      query = `DELETE FROM jadwal_quran WHERE id = ?`;
    } else if (tipe === 'kegiatan') {
      query = `DELETE FROM jadwal_kegiatan WHERE kegiatan_id = ?`;
    } else {
      return NextResponse.json({ error: 'Tipe jadwal tidak valid' }, { status: 400 });
    }

    await pool.execute(query, [id]);
    const { bumpBellScheduleVersion } = await import('@/lib/panggilan/ensurePanggilanRutinDB');
    await bumpBellScheduleVersion().catch(() => {});

    return NextResponse.json({ success: true, message: 'Jadwal berhasil dihapus' });
  } catch (error: any) {
    return NextResponse.json({ error: 'Server error: ' + error.message }, { status: 500 });
  }
}
