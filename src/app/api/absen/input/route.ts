import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { resolveToken } from '@/lib/auth/shortToken';
import { logAudit } from '@/lib/audit';
import { formatWaktuAbsensiGuru, hasAbsensiGuruUniqueDayIndex } from '@/lib/db/absensiGuruTime';

async function findExistingGuruAbsenRows(
  connection: any,
  hasUniqueDay: boolean,
  schedCol: string,
  guruId: number,
  tanggal: string,
  jadwalId: number
): Promise<RowDataPacket[]> {
  if (hasUniqueDay) {
    const [rows] = await connection.execute(
      `SELECT absensi_id, status FROM absensi_guru
       WHERE guru_id = ? AND tanggal = ?
       LIMIT 1`,
      [guruId, tanggal]
    );
    return rows as RowDataPacket[];
  }
  const [rows] = await connection.execute(
    `SELECT absensi_id, status FROM absensi_guru
     WHERE guru_id = ? AND tanggal = ? AND (${schedCol} = ? OR ${schedCol} IS NULL)
     ORDER BY (${schedCol} = ?) DESC LIMIT 1`,
    [guruId, tanggal, jadwalId, jadwalId]
  );
  return rows as RowDataPacket[];
}

export async function GET(request: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload || payload.role === 'wali_murid' || payload.role === 'tamu') {
      return NextResponse.json({ error: 'Akses ditolak' }, { status: 403 });
    }

    const { role, userId, username } = payload;
    const tokenAsrama = payload.namaAsrama || null;

    const { resolveAsrama } = await import('@/lib/auth/resolveAsrama');
    const namaAsrama = await resolveAsrama(userId, role, username || '', tokenAsrama);

    const { searchParams } = new URL(request.url);
    const tipe = searchParams.get('tipe');
    const kelas_id_param = searchParams.get('kelas_id');
    const jadwal_id_param = searchParams.get('jadwal_id'); // May be comma-separated for combined classes

    // Cabang khusus jadwal Hijriyah
    if (tipe === 'hijriyah') {
      const jId = parseInt(String(jadwal_id_param || kelas_id_param || '').split(',')[0] || '', 10);
      if (!Number.isFinite(jId) || jId <= 0) {
        return NextResponse.json({ error: 'jadwal_id Hijriyah tidak valid' }, { status: 400 });
      }
      const { getHijriAttendancePayload } = await import('@/lib/jadwal/hijriAttendance');
      const dateParam = searchParams.get('date') || undefined;
      const hijriRes = await getHijriAttendancePayload(jId, dateParam);
      if (!hijriRes) {
        return NextResponse.json({ error: 'Jadwal Hijriyah tidak ditemukan' }, { status: 404 });
      }
      return NextResponse.json({
        success: true,
        tipe: 'hijriyah',
        data: hijriRes.murid,
        murid: hijriRes.murid,
        nama_target: hijriRes.targetLabel,
        namaTarget: hijriRes.targetLabel,
        sudah_absen: hijriRes.sudah_absen,
        jadwal_info: hijriRes.jadwalInfo,
        jadwalInfo: hijriRes.jadwalInfo,
        hijri: hijriRes.hijri,
        tanggal: hijriRes.targetDate,
      });
    }

    // Kelas gabungan: kelas_id bisa berupa "12,13,14" (comma-separated)
    const kelas_id_list = (kelas_id_param || '').split(',').map(s => s.trim()).filter(Boolean);
    const kelas_id = kelas_id_list[0] || ''; // kelas_id pertama sebagai primary
    const jadwal_id_list = (jadwal_id_param || '').split(',').map(s => s.trim()).filter(Boolean);
    const jadwal_id = jadwal_id_list[0] || '';

    // Auto-expand kelas gabungan jika jadwal_id diberikan dan kelas_id_list <= 1
    if (jadwal_id && kelas_id_list.length <= 1) {
      try {
        if (tipe === 'madin') {
          const [primaryJadwal]: any = await pool.execute(
            'SELECT guru_id, hari, jam_mulai, jam_selesai FROM jadwal_madin WHERE jadwal_id = ? LIMIT 1',
            [jadwal_id]
          );
          if (primaryJadwal.length > 0) {
            const pj = primaryJadwal[0];
            const [combRows]: any = await pool.execute(
              'SELECT DISTINCT kelas_madin_id FROM jadwal_madin WHERE (guru_id = ? OR jadwal_id = ?) AND hari = ? AND jam_mulai = ? AND jam_selesai = ?',
              [pj.guru_id || 0, jadwal_id, pj.hari, pj.jam_mulai, pj.jam_selesai]
            );
            combRows.forEach((r: any) => {
              const kid = String(r.kelas_madin_id);
              if (!kelas_id_list.includes(kid)) kelas_id_list.push(kid);
            });
          }
        } else if (tipe === 'quran') {
          const [primaryJadwal]: any = await pool.execute(
            'SELECT guru_id, hari, jam_mulai, jam_selesai FROM jadwal_quran WHERE id = ? LIMIT 1',
            [jadwal_id]
          );
          if (primaryJadwal.length > 0) {
            const pj = primaryJadwal[0];
            const [combRows]: any = await pool.execute(
              'SELECT DISTINCT kelas_quran_id FROM jadwal_quran WHERE (guru_id = ? OR id = ?) AND hari = ? AND jam_mulai = ? AND jam_selesai = ?',
              [pj.guru_id || 0, jadwal_id, pj.hari, pj.jam_mulai, pj.jam_selesai]
            );
            combRows.forEach((r: any) => {
              const kid = String(r.kelas_quran_id);
              if (!kelas_id_list.includes(kid)) kelas_id_list.push(kid);
            });
          }
        }
      } catch (errComb) {
        console.warn('Error expanding combined schedule in input route:', errComb);
      }
    }

    if (!tipe || kelas_id_list.length === 0) return NextResponse.json({ error: 'Data tidak lengkap' }, { status: 400 });

    if (role === 'pengurus_asrama' || role === 'pengasuh') {
      if (!namaAsrama) {
        return NextResponse.json({ error: 'Akses ditolak: Asrama tidak terdefinisi' }, { status: 403 });
      }
      if (role === 'pengasuh' && (tipe === 'madin' || tipe === 'quran')) {
        return NextResponse.json({ error: 'Akses ditolak: Pengasuh hanya dapat mengakses absensi kegiatan pesantren' }, { status: 403 });
      }
      if (tipe === 'madin') {
        const [check] = await pool.execute<RowDataPacket[]>(
          `SELECT 1 FROM murid m 
           JOIN kamar km ON m.kamar_id = km.kamar_id 
           WHERE km.nama_asrama = ? AND (m.kelas_madin_id = ? OR m.kelas_madin_2_id = ?) LIMIT 1`,
          [namaAsrama, kelas_id, kelas_id]
        );
        if (check.length === 0) {
          return NextResponse.json({ error: 'Akses ditolak: Kelas Madin ini tidak memiliki santri dari asrama Anda' }, { status: 403 });
        }
      } else if (tipe === 'quran') {
        const [check] = await pool.execute<RowDataPacket[]>(
          `SELECT 1 FROM murid m 
           JOIN kamar km ON m.kamar_id = km.kamar_id 
           WHERE km.nama_asrama = ? AND m.kelas_quran_id = ?
           UNION
           SELECT 1 FROM kelas_quran
           WHERE nama_kelas LIKE ? AND id = ? LIMIT 1`,
          [namaAsrama, kelas_id, `%${namaAsrama}%`, kelas_id]
        );
        if (check.length === 0) {
          return NextResponse.json({ error: 'Akses ditolak: Kelas Qur\'an ini tidak memiliki santri dari asrama Anda' }, { status: 403 });
        }
      } else if (tipe === 'kegiatan') {
        const [check] = await pool.execute<RowDataPacket[]>(
          `SELECT 1 FROM kamar WHERE nama_asrama = ? AND kamar_id = ? LIMIT 1`,
          [namaAsrama, kelas_id]
        );
        if (check.length === 0) {
          return NextResponse.json({ error: 'Akses ditolak: Kamar ini tidak termasuk asrama Anda' }, { status: 403 });
        }
      }
    }

    let query = '';
    let params: any[] = [kelas_id];

    if ((role === 'pengurus_asrama' || role === 'pengasuh') && namaAsrama) {
      // Pengurus asrama hanya melihat santri dari asrama mereka sendiri
      if (tipe === 'madin') {
        query = `SELECT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.alamat, m.nama_wali, k.nama_kelas FROM murid m
          JOIN kamar km ON m.kamar_id = km.kamar_id
          LEFT JOIN kelas_madin k ON (m.kelas_madin_id = k.kelas_id OR m.kelas_madin_2_id = k.kelas_id)
          WHERE (m.kelas_madin_id = ? OR m.kelas_madin_2_id = ?) AND km.nama_asrama = ? ORDER BY k.nama_kelas ASC, m.nama ASC`;
        params = [kelas_id, kelas_id, namaAsrama];
      } else if (tipe === 'quran') {
        query = `SELECT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.alamat, m.nama_wali, k.nama_kelas FROM murid m
          JOIN kamar km ON m.kamar_id = km.kamar_id
          LEFT JOIN kelas_quran k ON m.kelas_quran_id = k.id
          WHERE m.kelas_quran_id = ? AND km.nama_asrama = ? ORDER BY k.nama_kelas ASC, m.nama ASC`;
        params = [kelas_id, namaAsrama];
      } else if (tipe === 'kegiatan') {
        query = 'SELECT murid_id, nis, nama, nama_panggilan, foto, alamat, nama_wali, km.nama_kamar as nama_kelas FROM murid m JOIN kamar km ON m.kamar_id = km.kamar_id WHERE m.kamar_id = ? ORDER BY km.nama_kamar ASC, m.nama ASC';
      } else {
        return NextResponse.json({ error: 'Tipe tidak valid' }, { status: 400 });
      }
    } else if (role === 'staff') {
      const asr = (namaAsrama || payload.asrama || '').toLowerCase();
      let genderFilter = '';
      if (asr.includes('putra') || asr.includes('asrama a') || asr === 'a') {
        genderFilter = " AND m.jenis_kelamin = 'Laki-laki'";
      } else if (asr.includes('putri') || asr.includes('asrama b') || asr.includes('asrama c') || asr.includes('asrama d') || asr.includes('asrama e') || asr.includes('asrama f') || ['b', 'c', 'd', 'e', 'f'].includes(asr.trim())) {
        genderFilter = " AND m.jenis_kelamin = 'Perempuan'";
      }

      if (tipe === 'madin') {
        query = `SELECT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.alamat, m.nama_wali, k.nama_kelas 
                 FROM murid m 
                 LEFT JOIN kelas_madin k ON (m.kelas_madin_id = k.kelas_id OR m.kelas_madin_2_id = k.kelas_id)
                 WHERE (m.kelas_madin_id = ? OR m.kelas_madin_2_id = ?)${genderFilter} 
                 ORDER BY k.nama_kelas ASC, m.nama ASC`;
        params = [kelas_id, kelas_id];
      } else if (tipe === 'quran') {
        query = `SELECT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.alamat, m.nama_wali, k.nama_kelas 
                 FROM murid m 
                 LEFT JOIN kelas_quran k ON m.kelas_quran_id = k.id 
                 WHERE m.kelas_quran_id = ?${genderFilter} 
                 ORDER BY k.nama_kelas ASC, m.nama ASC`;
        params = [kelas_id];
      } else if (tipe === 'kegiatan') {
        query = `SELECT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.alamat, m.nama_wali, k.nama_kamar as nama_kelas 
                 FROM murid m 
                 LEFT JOIN kamar k ON m.kamar_id = k.kamar_id 
                 WHERE m.kamar_id = ?${genderFilter} 
                 ORDER BY k.nama_kamar ASC, m.nama ASC`;
        params = [kelas_id];
      } else {
        return NextResponse.json({ error: 'Tipe tidak valid' }, { status: 400 });
      }
    } else {
      if (tipe === 'madin') {
        // Dukung kelas gabungan: murid dari semua kelas dalam daftar kelas_id_list
        const placeholders = kelas_id_list.map(() => '?').join(', ');
        query = `SELECT DISTINCT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.alamat, m.nama_wali, k.nama_kelas 
                 FROM murid m 
                 JOIN kelas_madin k ON (m.kelas_madin_id = k.kelas_id OR m.kelas_madin_2_id = k.kelas_id)
                 WHERE k.kelas_id IN (${placeholders}) 
                 ORDER BY k.nama_kelas ASC, m.nama ASC`;
        params = kelas_id_list;
      } else if (tipe === 'quran') {
        const placeholders = kelas_id_list.map(() => '?').join(', ');
        query = `SELECT DISTINCT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.alamat, m.nama_wali, k.nama_kelas 
                 FROM murid m 
                 JOIN kelas_quran k ON m.kelas_quran_id = k.id 
                 WHERE k.id IN (${placeholders}) 
                 ORDER BY k.nama_kelas ASC, m.nama ASC`;
        params = kelas_id_list;
      } else if (tipe === 'kegiatan') {
        const placeholders = kelas_id_list.map(() => '?').join(', ');
        query = `SELECT DISTINCT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.alamat, m.nama_wali, k.nama_kamar as nama_kelas 
                 FROM murid m 
                 JOIN kamar k ON m.kamar_id = k.kamar_id 
                 WHERE k.kamar_id IN (${placeholders}) 
                 ORDER BY k.nama_kamar ASC, m.nama ASC`;
        params = kelas_id_list;
      } else {
        return NextResponse.json({ error: 'Tipe tidak valid' }, { status: 400 });
      }
    }

    const [murid] = await pool.execute<RowDataPacket[]>(query, params);

    // Get today's date in YYYY-MM-DD (Asia/Jakarta WIB)
    const localISOTime = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());

    // Auto-sync data scan kamar ke absensi_kegiatan jika belum ada
    if (tipe === 'kegiatan') {
      try {
        await pool.execute(`
          INSERT INTO absensi_kegiatan (kegiatan_id, murid_id, tanggal, status, keterangan)
          SELECT ?, ak.murid_id, ak.tanggal, 'Hadir', 'Scan Kartu'
          FROM absensi_kamar ak
          JOIN murid m ON ak.murid_id = m.murid_id
          LEFT JOIN absensi_kegiatan existing 
            ON existing.kegiatan_id = ? 
            AND existing.murid_id = ak.murid_id 
            AND existing.tanggal = ak.tanggal
          WHERE ak.tanggal = ? 
            AND (m.kamar_id = ? OR ? = '') 
            AND existing.absensi_kegiatan_id IS NULL
        `, [jadwal_id, jadwal_id, localISOTime, kelas_id || '', kelas_id || '']);
      } catch (e) {
        console.error('Auto sync absensi_kamar -> absensi_kegiatan failed:', e);
      }
    }

    // Fetch existing attendance across all sibling schedules in this class session (Team Teaching)
    let siblingJadwalIds: any[] = [jadwal_id];
    try {
      if (tipe === 'madin') {
        const [sibRows]: any = await pool.execute(
          `SELECT j2.jadwal_id FROM jadwal_madin j1 JOIN jadwal_madin j2 ON j1.kelas_madin_id = j2.kelas_madin_id AND j1.hari = j2.hari AND j1.jam_mulai = j2.jam_mulai WHERE j1.jadwal_id = ?`,
          [jadwal_id]
        );
        siblingJadwalIds = Array.from(new Set([...siblingJadwalIds, ...sibRows.map((r: any) => r.jadwal_id)]));
      } else if (tipe === 'quran') {
        const [sibRows]: any = await pool.execute(
          `SELECT j2.id as jadwal_id FROM jadwal_quran j1 JOIN jadwal_quran j2 ON j1.kelas_quran_id = j2.kelas_quran_id AND j1.hari = j2.hari AND j1.jam_mulai = j2.jam_mulai WHERE j1.id = ?`,
          [jadwal_id]
        );
        siblingJadwalIds = Array.from(new Set([...siblingJadwalIds, ...sibRows.map((r: any) => r.jadwal_id)]));
      } else if (tipe === 'kegiatan') {
        const [sibRows]: any = await pool.execute(
          `SELECT j2.kegiatan_id as jadwal_id FROM jadwal_kegiatan j1 JOIN jadwal_kegiatan j2 ON j1.kamar_id = j2.kamar_id AND j1.hari = j2.hari AND j1.jam_mulai = j2.jam_mulai WHERE j1.kegiatan_id = ?`,
          [jadwal_id]
        );
        siblingJadwalIds = Array.from(new Set([...siblingJadwalIds, ...sibRows.map((r: any) => r.jadwal_id)]));
      }
    } catch (e) {
      console.warn('Find sibling schedules notice in input GET:', e);
    }

    const placeholdersJadwal = siblingJadwalIds.map(() => '?').join(',');

    // Cek ketersediaan kolom keterangan dan auto-add jika belum ada
    let hasKeteranganCol = true;
    try {
      const tableTarget = tipe === 'madin' ? 'absensi' : tipe === 'quran' ? 'absensi_quran' : 'absensi_kegiatan';
      const [colRows] = await pool.execute<RowDataPacket[]>(`SHOW COLUMNS FROM ${tableTarget} LIKE 'keterangan'`);
      if (colRows.length === 0) {
        hasKeteranganCol = false;
        try {
          await pool.execute(`ALTER TABLE ${tableTarget} ADD COLUMN keterangan TEXT NULL`);
          hasKeteranganCol = true;
        } catch (_) {}
      }
    } catch (_) {}

    const colKeterangan = hasKeteranganCol ? ', keterangan' : '';
    let existingQuery = '';
    let existingParams = [...siblingJadwalIds, localISOTime];

    if (tipe === 'madin') existingQuery = `SELECT murid_id, status${colKeterangan} FROM absensi WHERE jadwal_madin_id IN (${placeholdersJadwal}) AND tanggal = ?`;
    else if (tipe === 'quran') existingQuery = `SELECT murid_id, status${colKeterangan} FROM absensi_quran WHERE jadwal_quran_id IN (${placeholdersJadwal}) AND tanggal = ?`;
    else if (tipe === 'kegiatan') existingQuery = `SELECT murid_id, status${colKeterangan} FROM absensi_kegiatan WHERE kegiatan_id IN (${placeholdersJadwal}) AND tanggal = ?`;

    let existing: any[] = [];
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(existingQuery, existingParams);
      existing = rows;
    } catch (errEx: any) {
      console.warn('Notice querying existing absensi in input route:', errEx);
      try {
        const fallbackQuery = tipe === 'madin' 
          ? `SELECT murid_id, status FROM absensi WHERE jadwal_madin_id IN (${placeholdersJadwal}) AND tanggal = ?`
          : tipe === 'quran'
          ? `SELECT murid_id, status FROM absensi_quran WHERE jadwal_quran_id IN (${placeholdersJadwal}) AND tanggal = ?`
          : `SELECT murid_id, status FROM absensi_kegiatan WHERE kegiatan_id IN (${placeholdersJadwal}) AND tanggal = ?`;
        const [rows] = await pool.execute<RowDataPacket[]>(fallbackQuery, existingParams);
        existing = rows;
      } catch (_) {}
    }
    
    const existingMap = existing.reduce((acc: any, curr: any) => {
      let st = (curr.status || '').toString().trim();
      const stLower = st.toLowerCase();
      if (stLower === 'izin') st = 'Izin';
      else if (stLower === 'sakit') st = 'Sakit';
      else if (stLower === 'alpha' || stLower === 'alpa' || st === '') st = 'Alpha';
      else st = 'Hadir';

      acc[curr.murid_id] = { status: st, keterangan: curr.keterangan || '' };
      return acc;
    }, {});

    const mappedMurid = murid.map(m => ({
      ...m,
      status: existingMap[m.murid_id]?.status || 'Alpha',
      keterangan: existingMap[m.murid_id]?.keterangan || ''
    }));

    // Query nama kelas/kamar untuk laporan â€” dukung multiple kelas gabungan
    let namaTarget = 'Kelas/Kamar';
    try {
      if (tipe === 'madin') {
        const ph = kelas_id_list.map(() => '?').join(',');
        const [rows]: any = await pool.execute(`SELECT nama_kelas FROM kelas_madin WHERE kelas_id IN (${ph}) ORDER BY nama_kelas ASC`, kelas_id_list);
        if (rows.length > 0) namaTarget = `Kelas Madin ${rows.map((r: any) => r.nama_kelas).join(' & ')}`;
      } else if (tipe === 'quran') {
        const ph = kelas_id_list.map(() => '?').join(',');
        const [rows]: any = await pool.execute(`SELECT nama_kelas FROM kelas_quran WHERE id IN (${ph}) ORDER BY nama_kelas ASC`, kelas_id_list);
        if (rows.length > 0) namaTarget = `Kelas Qur'an ${rows.map((r: any) => r.nama_kelas).join(' & ')}`;
      } else if (tipe === 'kegiatan') {
        const [rows]: any = await pool.execute('SELECT nama_kamar, nama_asrama FROM kamar WHERE kamar_id = ? LIMIT 1', [kelas_id]);
        if (rows.length > 0) {
          namaTarget = `Kamar ${rows[0].nama_kamar} (${rows[0].nama_asrama || 'Asrama'})`;
        }
      }
    } catch (e) {
      console.error('Error fetching target name:', e);
    }

    const sudah_absen = existing.length > 0;

    // Query info jadwal (mata pelajaran, jam, guru) untuk ditampilkan di header halaman
    let jadwalInfo: { mata_pelajaran: string; jam_mulai: string; jam_selesai: string; guru_id?: number; guru_nama?: string; semua_guru?: string } | null = null;
    try {
      if (tipe === 'madin') {
        const [rows]: any = await pool.execute(
          `SELECT j.mata_pelajaran, j.jam_mulai, j.jam_selesai, j.hari, j.guru_id, g.nama AS guru_nama 
           FROM jadwal_madin j 
           LEFT JOIN guru g ON j.guru_id = g.guru_id 
           WHERE (j.jadwal_id = ? AND j.jadwal_id > 0) OR j.kelas_madin_id = ? 
           ORDER BY (j.jadwal_id = ?) DESC LIMIT 1`,
          [jadwal_id || 0, kelas_id, jadwal_id || 0]
        );
        if (rows.length > 0) {
          const mainRow = rows[0];
          // Cari semua guru kelompok yang mengajar mapel yang sama di kelas & hari & jam yang sama
          let semuaGuru = mainRow.guru_nama || 'Guru Madin';
          try {
            const [coTeacherRows]: any = await pool.execute(
              `SELECT DISTINCT g.nama 
               FROM jadwal_madin j 
               JOIN guru g ON j.guru_id = g.guru_id
               WHERE j.kelas_madin_id = ? 
                 AND TRIM(LOWER(j.mata_pelajaran)) = TRIM(LOWER(?))
                 AND (j.hari = ? OR j.hari IS NULL OR ? IS NULL)
                 AND (
                   j.jam_mulai = ? 
                   OR SUBSTRING(j.jam_mulai, 1, 5) = SUBSTRING(?, 1, 5) 
                   OR j.jam_mulai IS NULL 
                   OR ? IS NULL 
                   OR j.jam_mulai = ''
                 )
                 AND j.guru_id != ?
               ORDER BY g.nama ASC`,
              [
                kelas_id, 
                mainRow.mata_pelajaran || '', 
                mainRow.hari || '', 
                mainRow.hari || '', 
                mainRow.jam_mulai || '', 
                mainRow.jam_mulai || '', 
                mainRow.jam_mulai || '', 
                mainRow.guru_id || 0
              ]
            );
            if (coTeacherRows.length > 0) {
              const allTeacherNames = Array.from(new Set([
                mainRow.guru_nama,
                ...coTeacherRows.map((r: any) => r.nama)
              ].filter(Boolean)));
              if (allTeacherNames.length > 0) {
                semuaGuru = allTeacherNames.join(', ');
              }
            }
          } catch (_) {}
          jadwalInfo = {
            mata_pelajaran: mainRow.mata_pelajaran || '',
            jam_mulai: mainRow.jam_mulai || '',
            jam_selesai: mainRow.jam_selesai || '',
            guru_id: mainRow.guru_id,
            guru_nama: mainRow.guru_nama || 'Guru Madin',
            semua_guru: semuaGuru,
          };
        }
      } else if (tipe === 'quran') {
        const [rows]: any = await pool.execute(
          `SELECT j.mata_pelajaran, j.jam_mulai, j.jam_selesai, j.hari, j.guru_id, g.nama AS guru_nama 
           FROM jadwal_quran j 
           LEFT JOIN guru g ON j.guru_id = g.guru_id 
           WHERE (j.id = ? AND j.id > 0) OR j.kelas_quran_id = ? 
           ORDER BY (j.id = ?) DESC LIMIT 1`,
          [jadwal_id || 0, kelas_id, jadwal_id || 0]
        );
        if (rows.length > 0) {
          const mainRow = rows[0];
          let semuaGuru = mainRow.guru_nama || "Guru Qur'an";
          try {
            const [coTeacherRows]: any = await pool.execute(
              `SELECT DISTINCT g.nama 
               FROM jadwal_quran j 
               JOIN guru g ON j.guru_id = g.guru_id
               WHERE j.kelas_quran_id = ? 
                 AND TRIM(LOWER(j.mata_pelajaran)) = TRIM(LOWER(?))
                 AND (j.hari = ? OR j.hari IS NULL OR ? IS NULL)
                 AND (
                   j.jam_mulai = ? 
                   OR SUBSTRING(j.jam_mulai, 1, 5) = SUBSTRING(?, 1, 5) 
                   OR j.jam_mulai IS NULL 
                   OR ? IS NULL 
                   OR j.jam_mulai = ''
                 )
                 AND j.guru_id != ?
               ORDER BY g.nama ASC`,
              [
                kelas_id, 
                mainRow.mata_pelajaran || '', 
                mainRow.hari || '', 
                mainRow.hari || '', 
                mainRow.jam_mulai || '', 
                mainRow.jam_mulai || '', 
                mainRow.jam_mulai || '', 
                mainRow.guru_id || 0
              ]
            );
            if (coTeacherRows.length > 0) {
              const allTeacherNames = Array.from(new Set([
                mainRow.guru_nama,
                ...coTeacherRows.map((r: any) => r.nama)
              ].filter(Boolean)));
              if (allTeacherNames.length > 0) {
                semuaGuru = allTeacherNames.join(', ');
              }
            }
          } catch (_) {}
          jadwalInfo = {
            mata_pelajaran: mainRow.mata_pelajaran || '',
            jam_mulai: mainRow.jam_mulai || '',
            jam_selesai: mainRow.jam_selesai || '',
            guru_id: mainRow.guru_id,
            guru_nama: mainRow.guru_nama || "Guru Qur'an",
            semua_guru: semuaGuru,
          };
        }
      } else if (tipe === 'kegiatan') {
        const [rows]: any = await pool.execute(
          `SELECT j.nama_kegiatan AS mata_pelajaran, j.jam_mulai, j.jam_selesai, j.hari, j.guru_id, g.nama AS guru_nama 
           FROM jadwal_kegiatan j 
           LEFT JOIN guru g ON j.guru_id = g.guru_id 
           WHERE (j.kegiatan_id = ? AND j.kegiatan_id > 0) OR j.kamar_id = ? 
           ORDER BY (j.kegiatan_id = ?) DESC LIMIT 1`,
          [jadwal_id || 0, kelas_id, jadwal_id || 0]
        );
        if (rows.length > 0) {
          const mainRow = rows[0];
          let semuaGuru = mainRow.guru_nama || 'Pembina Asrama';
          try {
            const [coTeacherRows]: any = await pool.execute(
              `SELECT DISTINCT g.nama 
               FROM jadwal_kegiatan j 
               JOIN guru g ON j.guru_id = g.guru_id
               WHERE j.kamar_id = ? 
                 AND TRIM(LOWER(j.nama_kegiatan)) = TRIM(LOWER(?))
                 AND (j.hari = ? OR j.hari IS NULL OR ? IS NULL)
                 AND (
                   j.jam_mulai = ? 
                   OR SUBSTRING(j.jam_mulai, 1, 5) = SUBSTRING(?, 1, 5) 
                   OR j.jam_mulai IS NULL 
                   OR ? IS NULL 
                   OR j.jam_mulai = ''
                 )
                 AND j.guru_id != ?
               ORDER BY g.nama ASC`,
              [
                kelas_id, 
                mainRow.mata_pelajaran || '', 
                mainRow.hari || '', 
                mainRow.hari || '', 
                mainRow.jam_mulai || '', 
                mainRow.jam_mulai || '', 
                mainRow.jam_mulai || '', 
                mainRow.guru_id || 0
              ]
            );
            if (coTeacherRows.length > 0) {
              const allTeacherNames = Array.from(new Set([
                mainRow.guru_nama,
                ...coTeacherRows.map((r: any) => r.nama)
              ].filter(Boolean)));
              if (allTeacherNames.length > 0) {
                semuaGuru = allTeacherNames.join(', ');
              }
            }
          } catch (_) {}
          jadwalInfo = {
            mata_pelajaran: mainRow.mata_pelajaran || '',
            jam_mulai: mainRow.jam_mulai || '',
            jam_selesai: mainRow.jam_selesai || '',
            guru_id: mainRow.guru_id,
            guru_nama: mainRow.guru_nama || 'Pembina Asrama',
            semua_guru: semuaGuru,
          };
        }
      }
    } catch (e) {
      console.error('Error fetching jadwal info:', e);
    }

    if (jadwalInfo) {
      try {
        const schedCol = tipe === 'madin' ? 'jadwal_madin_id' : tipe === 'quran' ? 'jadwal_quran_id' : 'kegiatan_id';
        const [agRows]: any = await pool.execute(
          `SELECT ag.guru_id, ag.guru_badal_id, ag.status, ag.keterangan,
                  gb.nama AS badal_nama
           FROM absensi_guru ag
           LEFT JOIN guru gb ON ag.guru_badal_id = gb.guru_id
           WHERE ag.tanggal = ? AND ag.${schedCol} = ?
           LIMIT 1`,
          [localISOTime, jadwal_id || 0]
        );
        if (agRows.length > 0 && agRows[0].badal_nama) {
          (jadwalInfo as any).badal_nama = agRows[0].badal_nama;
        }
      } catch (errAg) {
        console.warn('Notice checking absensi_guru for badal in input route:', errAg);
      }
    }

    let lokasiTarget: { lat: number; lng: number; radius: number } | null = null;
    try {
      const [settingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan IN ("lat_pesantren", "lng_pesantren", "radius_absen")'
      );
      const settingsMap: Record<string, string> = {};
      settingRows.forEach(r => { settingsMap[r.nama_pengaturan] = r.nilai; });

      const targetLat = parseFloat((settingsMap['lat_pesantren'] || '').toString().replace(',', '.').trim());
      const targetLng = parseFloat((settingsMap['lng_pesantren'] || '').toString().replace(',', '.').trim());
      const maxRadius = parseFloat((settingsMap['radius_absen'] || '').toString().replace(',', '.').trim());

      if (!isNaN(targetLat) && !isNaN(targetLng)) {
        lokasiTarget = {
          lat: targetLat,
          lng: targetLng,
          radius: !isNaN(maxRadius) ? maxRadius : 50
        };
      }
    } catch (e) {
      console.warn('Error fetching pesantren location settings in input route:', e);
    }

    return NextResponse.json({ success: true, data: mappedMurid, namaTarget, sudah_absen, jadwalInfo, tanggal: localISOTime, lokasiTarget });
  } catch (err: any) {
    return NextResponse.json({ error: 'Server error: ' + err.message }, { status: 500 });
  }
}

function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth radius in meters
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export async function POST(request: Request) {
  const connection = await pool.getConnection();
  try {
    const body = await request.json();
    const { tipe, jadwal_id, jadwal_ids, absensi, quick_token } = body;

    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;

    let payload: any = null;
    if (token) {
      payload = verifyToken(token) as any;
    }

    // Dukung autentikasi aman via quick_token (tanpa perlu menanam cookie login penuh ke browser)
    let badalId: number | null = body.guru_badal_id ? Number(body.guru_badal_id) : null;
    let badalNama: string | null = body.guru_badal_nama ? String(body.guru_badal_nama).trim() || null : null;
    let tokenGuruId: number | null = null;
    let tokenGuruNama: string | null = null;
    let tokenDate: string | null = null;

    if (quick_token) {
      const qPayload = (await resolveToken(quick_token)) as any;
      if (qPayload && qPayload.type === 'quick_absen') {
        if (qPayload.badal_id) {
          badalId = Number(qPayload.badal_id);
        }
        if (qPayload.badal_nama && !badalNama) {
          badalNama = String(qPayload.badal_nama).trim() || null;
        }
        if (qPayload.guru_id) tokenGuruId = Number(qPayload.guru_id);
        if (qPayload.guru_nama) tokenGuruNama = String(qPayload.guru_nama).trim() || null;
        if (qPayload.date && /^\d{4}-\d{2}-\d{2}$/.test(String(qPayload.date))) {
          tokenDate = String(qPayload.date);
        }
        // Pastikan token quick_absen yang sah selalu mengotentikasi sesi absensi guru ini,
        // terutama jika user belum login, sesi kedaluwarsa, atau berstatus 'tamu' / 'wali_murid'
        if (!payload || payload.role === 'wali_murid' || payload.role === 'tamu' || payload.role === 'guru') {
          payload = {
            userId: qPayload.user_id || 0,
            username: `guru_${qPayload.guru_id}`,
            role: 'guru',
            guruId: qPayload.guru_id,
            nama: qPayload.guru_nama,
            badalId: qPayload.badal_id || null,
            badalNama: qPayload.badal_nama || null
          };
        }
      }
    }

    if (!payload || payload.role === 'wali_murid' || payload.role === 'tamu') {
      return NextResponse.json({ error: 'Akses tidak sah atau sesi telah berakhir' }, { status: 401 });
    }

    const targetJadwalIds = Array.isArray(jadwal_ids) && jadwal_ids.length > 0
      ? jadwal_ids
      : (jadwal_id ? [jadwal_id] : []);

    if (!tipe || targetJadwalIds.length === 0 || !absensi || !Array.isArray(absensi)) {
      return NextResponse.json({ error: 'Data tidak valid' }, { status: 400 });
    }

    // Cabang khusus simpan absensi jadwal Hijriyah (santri + guru)
    if (tipe === 'hijriyah') {
      const jId = parseInt(String(targetJadwalIds[0]), 10);
      if (!Number.isFinite(jId) || jId <= 0) {
        return NextResponse.json({ error: 'jadwal_id Hijriyah tidak valid' }, { status: 400 });
      }
      const { saveHijriAttendance } = await import('@/lib/jadwal/hijriAttendance');
      const saveRes = await saveHijriAttendance({
        jadwalId: jId,
        dateStr: tokenDate || body.tanggal || undefined,
        absensi,
        guruId: tokenGuruId || (payload.guruId ? Number(payload.guruId) : null),
        badalId: badalId || null,
        guruStatus: body.status_guru || 'Hadir',
      });
      return NextResponse.json({
        success: true,
        message: saveRes.message,
        hijri: saveRes.hijri,
        tanggal: saveRes.targetDate,
      });
    }

    const { role, userId, username } = payload;
    const tokenAsrama = payload.namaAsrama || null;
    const { resolveAsrama } = await import('@/lib/auth/resolveAsrama');
    const namaAsrama = await resolveAsrama(userId, role, username || '', tokenAsrama);

    // Validasi jangkauan radius lokasi absensi (berlaku untuk semua pengguna yang menginput absensi)
    const [settingRows] = await connection.execute<RowDataPacket[]>(
      'SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan IN ("lat_pesantren", "lng_pesantren", "radius_absen")'
    );
    const settingsMap: Record<string, string> = {};
    settingRows.forEach(r => { settingsMap[r.nama_pengaturan] = r.nilai; });

    // Bersihkan format desimal koma (,) menjadi titik (.)
    const targetLatStr = (settingsMap['lat_pesantren'] || '').toString().replace(',', '.').trim();
    const targetLngStr = (settingsMap['lng_pesantren'] || '').toString().replace(',', '.').trim();
    const maxRadiusStr = (settingsMap['radius_absen'] || '').toString().replace(',', '.').trim();

    const targetLat = parseFloat(targetLatStr);
    const targetLng = parseFloat(targetLngStr);
    const maxRadius = parseFloat(maxRadiusStr);

    if (!isNaN(targetLat) && !isNaN(targetLng) && !isNaN(maxRadius) && maxRadius > 0) {
      const rawUserLat = body.lokasi_lat ?? body.lat ?? '';
      const rawUserLng = body.lokasi_lng ?? body.lng ?? '';

      const userLat = parseFloat(rawUserLat.toString().replace(',', '.').trim());
      const userLng = parseFloat(rawUserLng.toString().replace(',', '.').trim());

      if (isNaN(userLat) || isNaN(userLng)) {
        return NextResponse.json({
          error: 'Absensi Ditolak: Lokasi GPS HP/perangkat Anda belum diizinkan atau tidak terdeteksi. Aktifkan fitur lokasi (GPS) untuk melakukan absensi.'
        }, { status: 400 });
      }

      const distanceMeters = calculateDistanceMeters(userLat, userLng, targetLat, targetLng);
      if (distanceMeters > maxRadius) {
        const distText = distanceMeters >= 1000 
          ? `${(distanceMeters / 1000).toFixed(2)} km` 
          : `${Math.round(distanceMeters)} meter`;
        const radiusText = maxRadius >= 1000 
          ? `${(maxRadius / 1000).toFixed(2)} km` 
          : `${Math.round(maxRadius)} meter`;

        return NextResponse.json({
          error: `Absensi Ditolak: Jarak lokasi Anda (${distText}) berada di luar batas radius yang ditentukan (maksimal ${radiusText} dari titik lokasi pesantren).`
        }, { status: 400 });
      }
    }

    if (role === 'pengurus_asrama' || role === 'pengasuh') {
      if (!namaAsrama) {
        return NextResponse.json({ error: 'Akses ditolak: Asrama tidak terdefinisi' }, { status: 403 });
      }
      if (role === 'pengasuh' && (tipe === 'madin' || tipe === 'quran')) {
        return NextResponse.json({ error: 'Akses ditolak: Pengasuh hanya dapat mengakses absensi kegiatan pesantren' }, { status: 403 });
      }
      
      let kelas_id = null;
      if (tipe === 'madin') {
        const [rows] = await connection.execute<RowDataPacket[]>(
          'SELECT kelas_madin_id FROM jadwal_madin WHERE jadwal_id = ? LIMIT 1',
          [jadwal_id]
        );
        if (rows.length > 0) kelas_id = rows[0].kelas_madin_id;
        
        if (!kelas_id) return NextResponse.json({ error: 'Jadwal tidak ditemukan' }, { status: 404 });
        
        const [check] = await connection.execute<RowDataPacket[]>(
          `SELECT 1 FROM murid m 
           JOIN kamar km ON m.kamar_id = km.kamar_id 
           WHERE km.nama_asrama = ? AND (m.kelas_madin_id = ? OR m.kelas_madin_2_id = ?) LIMIT 1`,
          [namaAsrama, kelas_id, kelas_id]
        );
        if (check.length === 0) {
          return NextResponse.json({ error: 'Akses ditolak: Kelas Madin ini tidak memiliki santri dari asrama Anda' }, { status: 403 });
        }
      } else if (tipe === 'quran') {
        const [rows] = await connection.execute<RowDataPacket[]>(
          'SELECT kelas_quran_id FROM jadwal_quran WHERE id = ? LIMIT 1',
          [jadwal_id]
        );
        if (rows.length > 0) kelas_id = rows[0].kelas_quran_id;
        
        if (!kelas_id) return NextResponse.json({ error: 'Jadwal tidak ditemukan' }, { status: 404 });
        
        const [check] = await connection.execute<RowDataPacket[]>(
          `SELECT 1 FROM murid m 
           JOIN kamar km ON m.kamar_id = km.kamar_id 
           WHERE km.nama_asrama = ? AND m.kelas_quran_id = ?
           UNION
           SELECT 1 FROM kelas_quran
           WHERE nama_kelas LIKE ? AND id = ? LIMIT 1`,
          [namaAsrama, kelas_id, `%${namaAsrama}%`, kelas_id]
        );
        if (check.length === 0) {
          return NextResponse.json({ error: 'Akses ditolak: Kelas Qur\'an ini tidak memiliki santri dari asrama Anda' }, { status: 403 });
        }
      } else if (tipe === 'kegiatan') {
        const [rows] = await connection.execute<RowDataPacket[]>(
          'SELECT kamar_id FROM jadwal_kegiatan WHERE kegiatan_id = ? LIMIT 1',
          [jadwal_id]
        );
        if (rows.length > 0) kelas_id = rows[0].kamar_id;
        
        if (!kelas_id) return NextResponse.json({ error: 'Jadwal tidak ditemukan' }, { status: 404 });
        
        const [check] = await connection.execute<RowDataPacket[]>(
          `SELECT 1 FROM kamar WHERE nama_asrama = ? AND kamar_id = ? LIMIT 1`,
          [namaAsrama, kelas_id]
        );
        if (check.length === 0) {
          return NextResponse.json({ error: 'Akses ditolak: Kamar ini tidak termasuk asrama Anda' }, { status: 403 });
        }
      }
    }

    // Get target date and time in Asia/Jakarta (WIB)
    const nowDateObj = new Date();
    const todayWIB = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(nowDateObj);
    const yesterdayWIB = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(
      new Date(nowDateObj.getTime() - 24 * 60 * 60 * 1000)
    );
    let localISOTime = todayWIB;
    if (tokenDate) {
      localISOTime = tokenDate;
    } else if (body.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(String(body.tanggal))) {
      const reqDate = String(body.tanggal);
      if (role === 'admin' || role === 'staff' || reqDate === todayWIB || reqDate === yesterdayWIB) {
        localISOTime = reqDate;
      }
    }
    const currentTime = nowDateObj.toLocaleTimeString('sv-SE', { timeZone: 'Asia/Jakarta', hour12: false });
    const waktuAbsensiVal = await formatWaktuAbsensiGuru(connection, localISOTime, currentTime);
    const hasUniqueDay = await hasAbsensiGuruUniqueDayIndex(connection);

    await connection.beginTransaction();

    // Check if guru_badal_id & keterangan column exists
    let hasBadalCol = false;
    let hasKeteranganCol = true;
    try {
      const tableTarget = tipe === 'madin' ? 'absensi' : tipe === 'quran' ? 'absensi_quran' : 'absensi_kegiatan';
      const [colRows] = await connection.execute<RowDataPacket[]>(
        `SHOW COLUMNS FROM ${tableTarget}`
      );
      const colNames = (colRows || []).map((c: any) => c.Field);
      hasBadalCol = colNames.includes('guru_badal_id');
      hasKeteranganCol = colNames.includes('keterangan');
      if (!hasKeteranganCol) {
        try {
          await connection.execute(`ALTER TABLE ${tableTarget} ADD COLUMN keterangan TEXT NULL`);
          hasKeteranganCol = true;
        } catch (_) {}
      }
    } catch (_) {}

    const tableTargetName = tipe === 'madin' ? 'absensi' : tipe === 'quran' ? 'absensi_quran' : 'absensi_kegiatan';
    const schedColName = tipe === 'madin' ? 'jadwal_madin_id' : tipe === 'quran' ? 'jadwal_quran_id' : 'kegiatan_id';

    const deleteQuery = `DELETE FROM ${tableTargetName} WHERE ${schedColName} = ? AND tanggal = ?`;

    const insertFields = [schedColName, 'murid_id', 'tanggal', 'status'];
    if (hasKeteranganCol) insertFields.push('keterangan');
    if (hasBadalCol) insertFields.push('guru_badal_id');

    const insertQuery = `INSERT INTO ${tableTargetName} (${insertFields.join(', ')}) VALUES (${insertFields.map(() => '?').join(', ')})`;

    // Find all sibling schedule IDs in this class session (Team Teaching)
    let allSessionJadwalIds = [...targetJadwalIds];
    try {
      if (tipe === 'madin') {
        const [sibRows]: any = await connection.execute(
          `SELECT j2.jadwal_id 
           FROM jadwal_madin j1 
           JOIN jadwal_madin j2 ON j1.kelas_madin_id = j2.kelas_madin_id AND j1.hari = j2.hari AND j1.jam_mulai = j2.jam_mulai AND (j1.mata_pelajaran = j2.mata_pelajaran OR j1.mata_pelajaran IS NULL OR j2.mata_pelajaran IS NULL)
           WHERE j1.jadwal_id IN (${targetJadwalIds.map(() => '?').join(',')})`,
          targetJadwalIds
        );
        allSessionJadwalIds = Array.from(new Set([...allSessionJadwalIds, ...sibRows.map((r: any) => r.jadwal_id)]));
      } else if (tipe === 'quran') {
        const [sibRows]: any = await connection.execute(
          `SELECT j2.id as jadwal_id 
           FROM jadwal_quran j1 
           JOIN jadwal_quran j2 ON j1.kelas_quran_id = j2.kelas_quran_id AND j1.hari = j2.hari AND j1.jam_mulai = j2.jam_mulai
           WHERE j1.id IN (${targetJadwalIds.map(() => '?').join(',')})`,
          targetJadwalIds
        );
        allSessionJadwalIds = Array.from(new Set([...allSessionJadwalIds, ...sibRows.map((r: any) => r.jadwal_id)]));
      } else if (tipe === 'kegiatan') {
        const [sibRows]: any = await connection.execute(
          `SELECT j2.kegiatan_id as jadwal_id 
           FROM jadwal_kegiatan j1 
           JOIN jadwal_kegiatan j2 ON j1.kamar_id = j2.kamar_id AND j1.hari = j2.hari AND j1.jam_mulai = j2.jam_mulai
           WHERE j1.kegiatan_id IN (${targetJadwalIds.map(() => '?').join(',')})`,
          targetJadwalIds
        );
        allSessionJadwalIds = Array.from(new Set([...allSessionJadwalIds, ...sibRows.map((r: any) => r.jadwal_id)]));
      }
    } catch (e) {
      console.warn('Find allSessionJadwalIds notice in input POST:', e);
    }

    // 1. Delete existing for today on all sibling schedules in this session to prevent duplication
    for (const sid of allSessionJadwalIds) {
      await connection.execute(deleteQuery, [sid, localISOTime]);
    }

    // Map schedules to class to avoid cross-inserting in combined classes (e.g. 1 MAK PUTRA & 1 MAK PUTRI)
    const schedClassMap: Record<number, number> = {};
    if (targetJadwalIds.length > 1) {
      try {
        if (tipe === 'madin') {
          const [sRows]: any = await connection.execute(
            `SELECT jadwal_id, kelas_madin_id FROM jadwal_madin WHERE jadwal_id IN (${targetJadwalIds.map(() => '?').join(',')})`,
            targetJadwalIds
          );
          sRows.forEach((r: any) => { schedClassMap[r.jadwal_id] = r.kelas_madin_id; });
        } else if (tipe === 'quran') {
          const [sRows]: any = await connection.execute(
            `SELECT id as jadwal_id, kelas_quran_id FROM jadwal_quran WHERE id IN (${targetJadwalIds.map(() => '?').join(',')})`,
            targetJadwalIds
          );
          sRows.forEach((r: any) => { schedClassMap[r.jadwal_id] = r.kelas_quran_id; });
        } else if (tipe === 'kegiatan') {
          const [sRows]: any = await connection.execute(
            `SELECT kegiatan_id as jadwal_id, kamar_id FROM jadwal_kegiatan WHERE kegiatan_id IN (${targetJadwalIds.map(() => '?').join(',')})`,
            targetJadwalIds
          );
          sRows.forEach((r: any) => { schedClassMap[r.jadwal_id] = r.kamar_id; });
        }
      } catch (_) {}
    }

    const studentClassMap: Record<number, { c1: number; c2: number }> = {};
    if (targetJadwalIds.length > 1 && absensi.length > 0) {
      try {
        const mIds = absensi.map((a: any) => a.murid_id).filter(Boolean);
        if (mIds.length > 0) {
          const [mRows]: any = await connection.execute(
            `SELECT murid_id, kelas_madin_id, kelas_madin_2_id, kelas_quran_id, kamar_id FROM murid WHERE murid_id IN (${mIds.map(() => '?').join(',')})`,
            mIds
          );
          mRows.forEach((r: any) => {
            if (tipe === 'madin') {
              studentClassMap[r.murid_id] = { c1: r.kelas_madin_id, c2: r.kelas_madin_2_id };
            } else if (tipe === 'quran') {
              studentClassMap[r.murid_id] = { c1: r.kelas_quran_id, c2: r.kelas_quran_id };
            } else {
              studentClassMap[r.murid_id] = { c1: r.kamar_id, c2: r.kamar_id };
            }
          });
        }
      } catch (_) {}
    }

    // 2. Insert new attendance & update nickname for target schedules
    const recordedGuruSessions = new Set<string>();
    for (const jId of targetJadwalIds) {
      const targetClass = schedClassMap[jId];
      for (const item of absensi) {
        if (targetClass && studentClassMap[item.murid_id]) {
          const sc = studentClassMap[item.murid_id];
          if (sc.c1 !== targetClass && sc.c2 !== targetClass) {
            continue; // Murid bukan dari kelas jadwal ini, lewati agar tidak dobel
          }
        }
        let cleanStatus = 'Hadir';
        const stLower = (item.status || '').toString().trim().toLowerCase();
        if (stLower === 'izin') cleanStatus = 'Izin';
        else if (stLower === 'sakit') cleanStatus = 'Sakit';
        else if (stLower === 'alpha' || stLower === 'alpa' || stLower === '') cleanStatus = 'Alpha';

        const insertParams: any[] = [
          jId,
          item.murid_id,
          localISOTime,
          cleanStatus,
        ];
        if (hasKeteranganCol) {
          insertParams.push(item.keterangan || '');
        }
        if (hasBadalCol) {
          insertParams.push(badalId || null);
        }

        await connection.execute(insertQuery, insertParams);

        if (item.nama_panggilan !== undefined) {
          await connection.execute(
            'UPDATE murid SET nama_panggilan = ? WHERE murid_id = ?',
            [item.nama_panggilan || null, item.murid_id]
          );
        }
      }

      // 3. Mark guru as Hadir (atau jika ada Guru Badal, catat kehadiran Badal dan izin Guru Utama)
      const schedCol = tipe === 'madin' ? 'jadwal_madin_id' : tipe === 'quran' ? 'jadwal_quran_id' : 'kegiatan_id';

      // Cari guru pengampu jadwal ini:
      // Prioritas 1: guru_id dari data jadwal di DB (pemilik jadwal sebenarnya)
      // Prioritas 2: tokenGuruId dari quick_token yang terverifikasi
      // Prioritas 3: payload.guruId jika guru menginput langsung tanpa jadwal guru_id
      let jadwalGuruId: number | null = null;
      let jRowGuruNama: string | null = null;
      let jJamMulai = '';
      let jMapel = '';
      try {
        const tbl = tipe === 'madin' ? 'jadwal_madin' : tipe === 'quran' ? 'jadwal_quran' : 'jadwal_kegiatan';
        const pk = tipe === 'madin' ? 'jadwal_id' : tipe === 'quran' ? 'id' : 'kegiatan_id';
        const mapelCol = tipe === 'kegiatan' ? 'j.nama_kegiatan' : 'j.mata_pelajaran';
        const [jRow]: any = await connection.execute(
          `SELECT j.guru_id, g.nama AS guru_nama, j.jam_mulai, ${mapelCol} AS mata_pelajaran
           FROM ${tbl} j
           LEFT JOIN guru g ON j.guru_id = g.guru_id
           WHERE j.${pk} = ? LIMIT 1`,
          [jId]
        );
        if (jRow.length > 0) {
          if (jRow[0].guru_id) jadwalGuruId = Number(jRow[0].guru_id);
          if (jRow[0].guru_nama) jRowGuruNama = String(jRow[0].guru_nama).trim() || null;
          jJamMulai = String(jRow[0].jam_mulai || '');
          jMapel = String(jRow[0].mata_pelajaran || '');
        }
      } catch (_) {}

      if (!jadwalGuruId) {
        jadwalGuruId = tokenGuruId || (payload.guruId ? Number(payload.guruId) : null);
      }

      const utamaNama = jRowGuruNama || tokenGuruNama || payload.nama || 'Guru';
      const guruSessionKey = `${jadwalGuruId || 0}_${badalId || 0}_${jJamMulai.slice(0, 5)}_${jMapel.trim().toLowerCase()}`;
      if (recordedGuruSessions.has(guruSessionKey)) {
        continue;
      }
      recordedGuruSessions.add(guruSessionKey);

      if (badalId) {
        try {
          // A. Catat Guru Badal sebagai Hadir
          const badalAbsen = await findExistingGuruAbsenRows(
            connection,
            hasUniqueDay,
            schedCol,
            badalId,
            localISOTime,
            jId
          );
          const badalKet = `Mengajar sebagai Badal ${utamaNama}`;
          if (badalAbsen.length === 0) {
            let insertBadal = '';
            if (tipe === 'madin') insertBadal = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_madin_id) VALUES (?, ?, "Hadir", ?, 0, ?, ?)';
            else if (tipe === 'quran') insertBadal = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_quran_id) VALUES (?, ?, "Hadir", ?, 0, ?, ?)';
            else if (tipe === 'kegiatan') insertBadal = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, kegiatan_id) VALUES (?, ?, "Hadir", ?, 0, ?, ?)';
            await connection.execute(insertBadal, [badalId, localISOTime, badalKet, waktuAbsensiVal, jId]);
          } else {
            await connection.execute(
              `UPDATE absensi_guru SET status = "Hadir", keterangan = ?, ${schedCol} = ?, waktu_absensi = ?, is_otomatis = 0 WHERE absensi_id = ?`,
              [badalKet, jId, waktuAbsensiVal, badalAbsen[0].absensi_id]
            );
          }

          // B. Pastikan Guru Utama tercatat Izin/Sakit dengan keterangan dibadal
          if (jadwalGuruId) {
            const guruUtamaAbsen = await findExistingGuruAbsenRows(
              connection,
              hasUniqueDay,
              schedCol,
              jadwalGuruId,
              localISOTime,
              jId
            );
            const utamaKet = `Izin (Dibadal oleh ${badalNama || 'Guru Pengganti'})`;
            if (guruUtamaAbsen.length === 0) {
              let insertUtama = '';
              if (tipe === 'madin') insertUtama = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_madin_id, guru_badal_id) VALUES (?, ?, "Izin", ?, 0, ?, ?, ?)';
              else if (tipe === 'quran') insertUtama = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_quran_id, guru_badal_id) VALUES (?, ?, "Izin", ?, 0, ?, ?, ?)';
              else if (tipe === 'kegiatan') insertUtama = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, kegiatan_id, guru_badal_id) VALUES (?, ?, "Izin", ?, 0, ?, ?, ?)';
              await connection.execute(insertUtama, [jadwalGuruId, localISOTime, utamaKet, waktuAbsensiVal, jId, badalId]);
            } else {
              await connection.execute(
                `UPDATE absensi_guru SET status = "Izin", keterangan = ?, guru_badal_id = ?, ${schedCol} = ?, waktu_absensi = ?, is_otomatis = 0 WHERE absensi_id = ?`,
                [utamaKet, badalId, jId, waktuAbsensiVal, guruUtamaAbsen[0].absensi_id]
              );
            }
          }
        } catch (badalErr) {
          console.warn('absensi_guru badal notice:', badalErr);
        }
      } else if (badalNama) {
        // Badal manual di luar data dewan guru (santri senior / alumni / tamu)
        try {
          if (jadwalGuruId) {
            const guruUtamaAbsen = await findExistingGuruAbsenRows(
              connection,
              hasUniqueDay,
              schedCol,
              jadwalGuruId,
              localISOTime,
              jId
            );
            const utamaKet = `Izin (Dibadal oleh ${badalNama})`;
            if (guruUtamaAbsen.length === 0) {
              let insertUtama = '';
              if (tipe === 'madin') insertUtama = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_madin_id) VALUES (?, ?, "Izin", ?, 0, ?, ?)';
              else if (tipe === 'quran') insertUtama = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_quran_id) VALUES (?, ?, "Izin", ?, 0, ?, ?)';
              else if (tipe === 'kegiatan') insertUtama = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, kegiatan_id) VALUES (?, ?, "Izin", ?, 0, ?, ?)';
              await connection.execute(insertUtama, [jadwalGuruId, localISOTime, utamaKet, waktuAbsensiVal, jId]);
            } else {
              await connection.execute(
                `UPDATE absensi_guru SET status = "Izin", keterangan = ?, ${schedCol} = ?, waktu_absensi = ?, is_otomatis = 0 WHERE absensi_id = ?`,
                [utamaKet, jId, waktuAbsensiVal, guruUtamaAbsen[0].absensi_id]
              );
            }
          }
        } catch (manualBadalErr) {
          console.warn('absensi_guru manual badal notice:', manualBadalErr);
        }
      } else if (jadwalGuruId) {
        // Pengajaran normal tanpa badal: guru pengampu jadwal dicatat Hadir
        try {
          const guruAbsen = await findExistingGuruAbsenRows(
            connection,
            hasUniqueDay,
            schedCol,
            jadwalGuruId,
            localISOTime,
            jId
          );
          if (guruAbsen.length === 0) {
            let insertGuru = '';
            if (tipe === 'madin') insertGuru = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_madin_id) VALUES (?, ?, "Hadir", "Menginput Absensi", 0, ?, ?)';
            else if (tipe === 'quran') insertGuru = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_quran_id) VALUES (?, ?, "Hadir", "Menginput Absensi", 0, ?, ?)';
            else if (tipe === 'kegiatan') insertGuru = 'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, kegiatan_id) VALUES (?, ?, "Hadir", "Menginput Absensi", 0, ?, ?)';
            
            await connection.execute(insertGuru, [jadwalGuruId, localISOTime, waktuAbsensiVal, jId]);
          } else {
            await connection.execute(
              `UPDATE absensi_guru SET status = "Hadir", keterangan = "Menginput Absensi", ${schedCol} = ?, waktu_absensi = ?, is_otomatis = 0 WHERE absensi_id = ?`,
              [jId, waktuAbsensiVal, guruAbsen[0].absensi_id]
            );
          }
        } catch (guruErr) {
          console.warn('absensi_guru non-fatal notice:', guruErr);
        }
      }
    }

    await connection.commit();

    // Catat ke audit log (async, tidak blocking operasi utama)
    const tabelAbsen = tipe === 'madin' ? 'absensi' : tipe === 'quran' ? 'absensi_quran' : 'absensi_kegiatan';
    const ipAddress = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '';
    const auditKeterangan = badalId
      ? `Input absen ${tipe} oleh Guru Badal (${badalNama || badalId}) menggantikan ${payload.nama || payload.username || ''} untuk ${absensi.length} santri, tanggal ${localISOTime}`
      : `Input absen ${tipe} untuk ${absensi.length} santri, tanggal ${localISOTime}`;

    logAudit({
      userId: payload.userId || null,
      userNama: payload.username || payload.name || '',
      userRole: payload.role || '',
      aksi: 'simpan_absen',
      tabel: tabelAbsen,
      recordId: parseInt(jadwal_id as string) || null,
      keterangan: auditKeterangan,
      dataBaru: { jadwal_id, tipe, tanggal: localISOTime, jumlah: absensi.length, badal_id: badalId || null },
      ipAddress: ipAddress.split(',')[0].trim(),
    });

    return NextResponse.json({ success: true, message: 'Absensi berhasil disimpan' });
  } catch (err: any) {
    await connection.rollback();
    return NextResponse.json({ error: 'Gagal menyimpan absensi: ' + err.message }, { status: 500 });
  } finally {
    connection.release();
  }
}
