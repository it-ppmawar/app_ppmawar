import { NextResponse } from 'next/server';
import { resolveToken } from '@/lib/auth/shortToken';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';

export async function POST(request: Request) {
  try {
    const { token } = await request.json();
    if (!token) {
      return NextResponse.json({ error: 'Token tidak ditemukan' }, { status: 400 });
    }

    const payload = await resolveToken(token);
    if (!payload || (payload as any).type !== 'quick_absen') {
      let waktuTenggang = 3;
      try {
        const [stgRows] = await pool.execute<RowDataPacket[]>(
          'SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = "waktu_tenggang_absensi" LIMIT 1'
        );
        if (stgRows.length > 0 && stgRows[0].nilai) {
          const parsed = parseInt(stgRows[0].nilai);
          if (!isNaN(parsed) && parsed > 0) waktuTenggang = parsed;
        }
      } catch (_) {}
      return NextResponse.json({ error: `Token tidak valid atau sudah kadaluarsa (${waktuTenggang} jam)` }, { status: 401 });
    }

    const { guru_id, guru_nama, badal_id, badal_nama, user_id, jadwal_id, tipe, date } = payload as any;

    // Catatan Keamanan: Jangan tanam cookie session login penuh ke browser penerima tautan
    // agar tautan yang dibagikan ke guru badal / perwakilan aman dan tidak membocorkan akses dashboard pemilik asli.

    // Ambil detail jadwal & murid sesuai tipe
    let jadwalDetail: any = null;
    let muridList: any[] = [];

    const targetDate = date || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());

    if (tipe === 'madin') {
      const [primaryRows] = await pool.execute<RowDataPacket[]>(
        `SELECT j.jadwal_id, j.jam_mulai, j.jam_selesai, j.mata_pelajaran, j.hari, j.guru_id,
                j.kelas_madin_id as kelas_id, k.nama_kelas,
                g.nama AS guru_nama
         FROM jadwal_madin j
         JOIN kelas_madin k ON j.kelas_madin_id = k.kelas_id
         LEFT JOIN guru g ON j.guru_id = g.guru_id
         WHERE j.jadwal_id = ?`,
        [jadwal_id]
      );
      if (primaryRows.length > 0) {
        const primary = primaryRows[0];
        // Cari semua jadwal gabungan guru yang sama pada hari & jam yang sama
        const [allCombinedRows] = await pool.execute<RowDataPacket[]>(
          `SELECT j.jadwal_id, j.jam_mulai, j.jam_selesai, j.mata_pelajaran, j.hari,
                  j.kelas_madin_id as kelas_id, k.nama_kelas
           FROM jadwal_madin j
           JOIN kelas_madin k ON j.kelas_madin_id = k.kelas_id
           WHERE (j.guru_id = ? OR j.jadwal_id = ?) AND j.hari = ? AND j.jam_mulai = ? AND j.jam_selesai = ?`,
          [primary.guru_id || 0, primary.jadwal_id, primary.hari, primary.jam_mulai, primary.jam_selesai]
        );
        const combinedSchedules = allCombinedRows.length > 0 ? allCombinedRows : [primary];
        const combinedKelasIds = Array.from(new Set(combinedSchedules.map((s: any) => s.kelas_id)));
        const combinedJadwalIds = Array.from(new Set(combinedSchedules.map((s: any) => s.jadwal_id)));
        const combinedKelasNama = Array.from(new Set(combinedSchedules.map((s: any) => s.nama_kelas))).join(' & ');
        const combinedMapel = Array.from(new Set(combinedSchedules.map((s: any) => s.mata_pelajaran).filter(Boolean))).join(' & ');

        // Cari semua guru kelompok (co-teachers) pada kelas, hari, jam & mapel yang sama
        let semuaGuru = primary.guru_nama || '';
        try {
          const placeholders = combinedKelasIds.map(() => '?').join(',');
          const [coTeacherRows] = await pool.execute<RowDataPacket[]>(
            `SELECT DISTINCT g.nama 
             FROM jadwal_madin j 
             JOIN guru g ON j.guru_id = g.guru_id
             WHERE j.kelas_madin_id IN (${placeholders})
               AND TRIM(LOWER(j.mata_pelajaran)) = TRIM(LOWER(?))
               AND (j.hari = ? OR j.hari IS NULL OR ? IS NULL)
               AND (
                 j.jam_mulai = ? 
                 OR SUBSTRING(j.jam_mulai, 1, 5) = SUBSTRING(?, 1, 5) 
                 OR j.jam_mulai IS NULL 
                 OR ? IS NULL 
                 OR j.jam_mulai = ''
               )
             ORDER BY g.nama ASC`,
            [
              ...combinedKelasIds,
              primary.mata_pelajaran || '',
              primary.hari || '',
              primary.hari || '',
              primary.jam_mulai || '',
              primary.jam_mulai || '',
              primary.jam_mulai || ''
            ]
          );
          if (coTeacherRows.length > 0) {
            const allTeacherNames = Array.from(new Set([
              primary.guru_nama,
              ...coTeacherRows.map((r: any) => r.nama)
            ].filter(Boolean)));
            if (allTeacherNames.length > 0) {
              semuaGuru = allTeacherNames.join(', ');
            }
          }
        } catch (e) {
          console.warn('Error fetching co-teachers in quick-verify madin:', e);
        }

        jadwalDetail = {
          ...primary,
          nama_kelas: combinedKelasNama,
          mata_pelajaran: combinedMapel || primary.mata_pelajaran,
          guru_nama: primary.guru_nama || '',
          semua_guru: semuaGuru,
          jadwal_ids: combinedJadwalIds,
          kelas_ids: combinedKelasIds,
        };

        const placeholders = combinedKelasIds.map(() => '?').join(',');
        const [mRows] = await pool.execute<RowDataPacket[]>(
          `SELECT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.nama_wali, m.no_wali, m.no_hp, m.alamat, m.jenis_kelamin,
                  m.kelas_madin_id, m.kelas_madin_2_id, k.nama_kelas
           FROM murid m
           JOIN kelas_madin k ON (m.kelas_madin_id = k.kelas_id OR m.kelas_madin_2_id = k.kelas_id)
           WHERE k.kelas_id IN (${placeholders})
           ORDER BY k.nama_kelas ASC, m.nama ASC`,
          [...combinedKelasIds]
        );
        muridList = mRows;
      }
    } else if (tipe === 'quran') {
      const [primaryRows] = await pool.execute<RowDataPacket[]>(
        `SELECT j.id as jadwal_id, j.jam_mulai, j.jam_selesai, j.mata_pelajaran, j.hari, j.guru_id,
                j.kelas_quran_id as kelas_id, k.nama_kelas,
                g.nama AS guru_nama
         FROM jadwal_quran j
         JOIN kelas_quran k ON j.kelas_quran_id = k.id
         LEFT JOIN guru g ON j.guru_id = g.guru_id
         WHERE j.id = ?`,
        [jadwal_id]
      );
      if (primaryRows.length > 0) {
        const primary = primaryRows[0];
        const [allCombinedRows] = await pool.execute<RowDataPacket[]>(
          `SELECT j.id as jadwal_id, j.jam_mulai, j.jam_selesai, j.mata_pelajaran, j.hari,
                  j.kelas_quran_id as kelas_id, k.nama_kelas
           FROM jadwal_quran j
           JOIN kelas_quran k ON j.kelas_quran_id = k.id
           WHERE (j.guru_id = ? OR j.id = ?) AND j.hari = ? AND j.jam_mulai = ? AND j.jam_selesai = ?`,
          [primary.guru_id || 0, primary.jadwal_id, primary.hari, primary.jam_mulai, primary.jam_selesai]
        );
        const combinedSchedules = allCombinedRows.length > 0 ? allCombinedRows : [primary];
        const combinedKelasIds = Array.from(new Set(combinedSchedules.map((s: any) => s.kelas_id)));
        const combinedJadwalIds = Array.from(new Set(combinedSchedules.map((s: any) => s.jadwal_id)));
        const combinedKelasNama = Array.from(new Set(combinedSchedules.map((s: any) => s.nama_kelas))).join(' & ');
        const combinedMapel = Array.from(new Set(combinedSchedules.map((s: any) => s.mata_pelajaran).filter(Boolean))).join(' & ');

        // Cari semua guru kelompok (co-teachers) pada kelas, hari, jam & mapel yang sama
        let semuaGuru = primary.guru_nama || '';
        try {
          const placeholders = combinedKelasIds.map(() => '?').join(',');
          const [coTeacherRows] = await pool.execute<RowDataPacket[]>(
            `SELECT DISTINCT g.nama 
             FROM jadwal_quran j 
             JOIN guru g ON j.guru_id = g.guru_id
             WHERE j.kelas_quran_id IN (${placeholders})
               AND TRIM(LOWER(j.mata_pelajaran)) = TRIM(LOWER(?))
               AND (j.hari = ? OR j.hari IS NULL OR ? IS NULL)
               AND (
                 j.jam_mulai = ? 
                 OR SUBSTRING(j.jam_mulai, 1, 5) = SUBSTRING(?, 1, 5) 
                 OR j.jam_mulai IS NULL 
                 OR ? IS NULL 
                 OR j.jam_mulai = ''
               )
             ORDER BY g.nama ASC`,
            [
              ...combinedKelasIds,
              primary.mata_pelajaran || '',
              primary.hari || '',
              primary.hari || '',
              primary.jam_mulai || '',
              primary.jam_mulai || '',
              primary.jam_mulai || ''
            ]
          );
          if (coTeacherRows.length > 0) {
            const allTeacherNames = Array.from(new Set([
              primary.guru_nama,
              ...coTeacherRows.map((r: any) => r.nama)
            ].filter(Boolean)));
            if (allTeacherNames.length > 0) {
              semuaGuru = allTeacherNames.join(', ');
            }
          }
        } catch (e) {
          console.warn('Error fetching co-teachers in quick-verify quran:', e);
        }

        jadwalDetail = {
          ...primary,
          nama_kelas: combinedKelasNama,
          mata_pelajaran: combinedMapel || primary.mata_pelajaran,
          guru_nama: primary.guru_nama || '',
          semua_guru: semuaGuru,
          jadwal_ids: combinedJadwalIds,
          kelas_ids: combinedKelasIds,
        };

        const placeholders = combinedKelasIds.map(() => '?').join(',');
        const [mRows] = await pool.execute<RowDataPacket[]>(
          `SELECT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.nama_wali, m.no_wali, m.no_hp, m.alamat, m.jenis_kelamin,
                  m.kelas_quran_id, k.nama_kelas
           FROM murid m
           JOIN kelas_quran k ON m.kelas_quran_id = k.id
           WHERE k.id IN (${placeholders})
           ORDER BY k.nama_kelas ASC, m.nama ASC`,
          [...combinedKelasIds]
        );
        muridList = mRows;
      }
    } else if (tipe === 'kamar' || tipe === 'kegiatan') {
      const [primaryRows] = await pool.execute<RowDataPacket[]>(
        `SELECT j.kegiatan_id as jadwal_id, j.jam_mulai, j.jam_selesai, j.nama_kegiatan as mata_pelajaran, j.hari, j.guru_id,
                j.kamar_id as kelas_id, k.nama_kamar as nama_kelas,
                g.nama AS guru_nama
         FROM jadwal_kegiatan j
         JOIN kamar k ON j.kamar_id = k.kamar_id
         LEFT JOIN guru g ON j.guru_id = g.guru_id
         WHERE j.kegiatan_id = ?`,
        [jadwal_id]
      );
      if (primaryRows.length > 0) {
        const primary = primaryRows[0];
        const [allCombinedRows] = await pool.execute<RowDataPacket[]>(
          `SELECT j.kegiatan_id as jadwal_id, j.jam_mulai, j.jam_selesai, j.nama_kegiatan as mata_pelajaran, j.hari,
                  j.kamar_id as kelas_id, k.nama_kamar as nama_kelas
           FROM jadwal_kegiatan j
           JOIN kamar k ON j.kamar_id = k.kamar_id
           WHERE (j.guru_id = ? OR j.kegiatan_id = ?) AND j.hari = ? AND j.jam_mulai = ? AND j.jam_selesai = ?`,
          [primary.guru_id || 0, primary.jadwal_id, primary.hari, primary.jam_mulai, primary.jam_selesai]
        );
        const combinedSchedules = allCombinedRows.length > 0 ? allCombinedRows : [primary];
        const combinedKelasIds = Array.from(new Set(combinedSchedules.map((s: any) => s.kelas_id)));
        const combinedJadwalIds = Array.from(new Set(combinedSchedules.map((s: any) => s.jadwal_id)));
        const combinedKelasNama = Array.from(new Set(combinedSchedules.map((s: any) => s.nama_kamar || s.nama_kelas))).join(' & ');
        const combinedMapel = Array.from(new Set(combinedSchedules.map((s: any) => s.mata_pelajaran).filter(Boolean))).join(' & ');

        // Cari semua guru kelompok / pembina bersama
        let semuaGuru = primary.guru_nama || '';
        try {
          const placeholders = combinedKelasIds.map(() => '?').join(',');
          const [coTeacherRows] = await pool.execute<RowDataPacket[]>(
            `SELECT DISTINCT g.nama 
             FROM jadwal_kegiatan j 
             JOIN guru g ON j.guru_id = g.guru_id
             WHERE j.kamar_id IN (${placeholders})
               AND TRIM(LOWER(j.nama_kegiatan)) = TRIM(LOWER(?))
               AND (j.hari = ? OR j.hari IS NULL OR ? IS NULL)
               AND (
                 j.jam_mulai = ? 
                 OR SUBSTRING(j.jam_mulai, 1, 5) = SUBSTRING(?, 1, 5) 
                 OR j.jam_mulai IS NULL 
                 OR ? IS NULL 
                 OR j.jam_mulai = ''
               )
             ORDER BY g.nama ASC`,
            [
              ...combinedKelasIds,
              primary.nama_kegiatan || '',
              primary.hari || '',
              primary.hari || '',
              primary.jam_mulai || '',
              primary.jam_mulai || '',
              primary.jam_mulai || ''
            ]
          );
          if (coTeacherRows.length > 0) {
            const allTeacherNames = Array.from(new Set([
              primary.guru_nama,
              ...coTeacherRows.map((r: any) => r.nama)
            ].filter(Boolean)));
            if (allTeacherNames.length > 0) {
              semuaGuru = allTeacherNames.join(', ');
            }
          }
        } catch (e) {
          console.warn('Error fetching co-teachers in quick-verify kegiatan:', e);
        }

        jadwalDetail = {
          ...primary,
          nama_kelas: combinedKelasNama,
          mata_pelajaran: combinedMapel || primary.mata_pelajaran,
          guru_nama: primary.guru_nama || '',
          semua_guru: semuaGuru,
          jadwal_ids: combinedJadwalIds,
          kelas_ids: combinedKelasIds,
        };

        const placeholders = combinedKelasIds.map(() => '?').join(',');
        const [mRows] = await pool.execute<RowDataPacket[]>(
          `SELECT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.nama_wali, m.no_wali, m.no_hp, m.alamat, m.jenis_kelamin,
                  m.kamar_id, k.nama_kamar as nama_kelas
           FROM murid m
           JOIN kamar k ON m.kamar_id = k.kamar_id
           WHERE k.kamar_id IN (${placeholders})
           ORDER BY k.nama_kamar ASC, m.nama ASC`,
          [...combinedKelasIds]
        );
        muridList = mRows;
      }
    } else if (tipe === 'hijriyah') {
      const { getHijriAttendancePayload } = await import('@/lib/jadwal/hijriAttendance');
      const hData = await getHijriAttendancePayload(Number(jadwal_id), targetDate);
      if (hData) {
        jadwalDetail = {
          jadwal_id: hData.jadwal.id,
          jam_mulai: hData.jadwal.jam_mulai,
          jam_selesai: hData.jadwal.jam_selesai,
          mata_pelajaran: hData.jadwal.nama_kegiatan,
          hari: hData.hijri.hariLabelPesantren,
          guru_id: hData.jadwal.guru_id,
          kelas_id: hData.jadwal.target_id || hData.jadwal.id,
          nama_kelas: hData.targetLabel,
          guru_nama: hData.jadwal.guru_nama || '',
          semua_guru: hData.jadwal.guru_nama || '',
          jadwal_ids: [hData.jadwal.id],
          kelas_ids: [hData.jadwal.target_id || hData.jadwal.id],
          hijri_label: hData.hijri.formattedMalamLatin,
        };
        muridList = hData.murid;
      }
    }

    if (!jadwalDetail) {
      return NextResponse.json({ error: 'Detail jadwal tidak ditemukan di DB' }, { status: 404 });
    }

    // ====== VALIDASI WAKTU KETAT: cek window akses berdasarkan jadwal ======
    try {
      // Ambil tanggal & waktu WIB secara akurat
      const nowDate = new Date();
      // todayWIB: format YYYY-MM-DD dalam zona WIB (en-CA menghasilkan format ISO date langsung)
      const todayWIB = nowDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

      // nowWIB dipakai untuk pengecekan jam (getHours/getMinutes dalam WIB)
      const nowWIBStr = nowDate.toLocaleString('en-US', { timeZone: 'Asia/Jakarta', hour12: false });
      const nowWIBParsed = new Date(nowWIBStr);

      // Validasi tanggal: token harus untuk hari ini
      if (targetDate !== todayWIB) {
        return NextResponse.json({
          error: `Link absensi ini untuk tanggal ${targetDate}, bukan hari ini (${todayWIB}). Silakan gunakan link terbaru.`
        }, { status: 401 });
      }

      // Parse jam_mulai dan jam_selesai jadwal
      const parseTimeSecs = (t: string): number => {
        if (!t) return 0;
        const parts = t.split(':').map(Number);
        return (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
      };

      const nowSecs = nowWIBParsed.getHours() * 3600 + nowWIBParsed.getMinutes() * 60 + nowWIBParsed.getSeconds();
      const mulaiSecs = parseTimeSecs(jadwalDetail.jam_mulai);
      const selesaiSecs = parseTimeSecs(jadwalDetail.jam_selesai);

      // Window valid: waktu_mulai_absensi menit sebelum mulai s.d. selesai + waktu_tenggang_absensi jam
      let waktuTenggangWindow = 3;
      let waktuMulaiMinutes = 30;
      try {
        const [stgRows2] = await pool.execute<RowDataPacket[]>(
          'SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan IN ("waktu_tenggang_absensi", "waktu_mulai_absensi")'
        );
        stgRows2.forEach((row: any) => {
          if (row.nama_pengaturan === 'waktu_tenggang_absensi') {
            const p = parseInt(row.nilai);
            if (!isNaN(p) && p > 0) waktuTenggangWindow = p;
          } else if (row.nama_pengaturan === 'waktu_mulai_absensi') {
            const p = parseInt(row.nilai);
            if (!isNaN(p) && p >= 0) waktuMulaiMinutes = p;
          }
        });
      } catch (_) {}

      const windowStart = mulaiSecs - waktuMulaiMinutes * 60;
      const windowEnd = selesaiSecs + waktuTenggangWindow * 3600;

      if (nowSecs < windowStart) {
        const selisihMenit = Math.ceil((windowStart - nowSecs) / 60);
        return NextResponse.json({
          error: `Absensi belum bisa diisi. Jadwal dimulai pukul ${jadwalDetail.jam_mulai}. Tautan ini dapat diakses ${waktuMulaiMinutes} menit sebelum jadwal dimulai (silakan coba ${selisihMenit} menit lagi).`
        }, { status: 401 });
      }

      if (nowSecs > windowEnd) {
        return NextResponse.json({
          error: `Waktu absensi telah berakhir. Jadwal ${jadwalDetail.jam_mulai}–${jadwalDetail.jam_selesai} hanya dapat diakses maksimal hingga ${waktuTenggangWindow} jam setelah jam selesai.`
        }, { status: 401 });
      }
    } catch (timeCheckErr) {
      // Jika validasi waktu error, tetap lanjutkan (jangan block user)
      console.warn('[quick-verify] Gagal validasi waktu:', timeCheckErr);
    }
    // ====== END VALIDASI WAKTU ======


    // Ambil data absensi yang sudah pernah tersimpan untuk tanggal ini dari semua jadwal_ids & jadwal kelompok (Team Teaching)
    let existingMap: { [murid_id: number]: string } = {};
    const jIds = jadwalDetail.jadwal_ids || [jadwal_id];
    let siblingJadwalIds: any[] = [...jIds];

    try {
      if (tipe === 'madin') {
        const [sibRows]: any = await pool.execute(
          `SELECT j2.jadwal_id 
           FROM jadwal_madin j1 
           JOIN jadwal_madin j2 ON j1.kelas_madin_id = j2.kelas_madin_id AND j1.hari = j2.hari AND j1.jam_mulai = j2.jam_mulai
           WHERE j1.jadwal_id IN (${jIds.map(() => '?').join(',')})`,
          jIds
        );
        siblingJadwalIds = Array.from(new Set([...siblingJadwalIds, ...sibRows.map((r: any) => r.jadwal_id)]));
      } else if (tipe === 'quran') {
        const [sibRows]: any = await pool.execute(
          `SELECT j2.id as jadwal_id 
           FROM jadwal_quran j1 
           JOIN jadwal_quran j2 ON j1.kelas_quran_id = j2.kelas_quran_id AND j1.hari = j2.hari AND j1.jam_mulai = j2.jam_mulai
           WHERE j1.id IN (${jIds.map(() => '?').join(',')})`,
          jIds
        );
        siblingJadwalIds = Array.from(new Set([...siblingJadwalIds, ...sibRows.map((r: any) => r.jadwal_id)]));
      } else if (tipe === 'kamar' || tipe === 'kegiatan') {
        const [sibRows]: any = await pool.execute(
          `SELECT j2.kegiatan_id as jadwal_id 
           FROM jadwal_kegiatan j1 
           JOIN jadwal_kegiatan j2 ON j1.kamar_id = j2.kamar_id AND j1.hari = j2.hari AND j1.jam_mulai = j2.jam_mulai
           WHERE j1.kegiatan_id IN (${jIds.map(() => '?').join(',')})`,
          jIds
        );
        siblingJadwalIds = Array.from(new Set([...siblingJadwalIds, ...sibRows.map((r: any) => r.jadwal_id)]));
      }
    } catch (e) {
      console.warn('Find sibling schedules notice in quick-verify:', e);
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
    if (tipe === 'madin') existingQuery = `SELECT murid_id, status${colKeterangan} FROM absensi WHERE jadwal_madin_id IN (${placeholdersJadwal}) AND tanggal = ?`;
    else if (tipe === 'quran') existingQuery = `SELECT murid_id, status${colKeterangan} FROM absensi_quran WHERE jadwal_quran_id IN (${placeholdersJadwal}) AND tanggal = ?`;
    else if (tipe === 'kamar' || tipe === 'kegiatan') existingQuery = `SELECT murid_id, status${colKeterangan} FROM absensi_kegiatan WHERE kegiatan_id IN (${placeholdersJadwal}) AND tanggal = ?`;

    const existingKeteranganMap: { [id: number]: string } = {};
    if (existingQuery) {
      let existingRows: any[] = [];
      try {
        const [rows] = await pool.execute<RowDataPacket[]>(existingQuery, [...siblingJadwalIds, targetDate]);
        existingRows = rows;
      } catch (errEx) {
        console.warn('Notice querying existing in quick-verify:', errEx);
        try {
          const fallbackQuery = tipe === 'madin'
            ? `SELECT murid_id, status FROM absensi WHERE jadwal_madin_id IN (${placeholdersJadwal}) AND tanggal = ?`
            : tipe === 'quran'
            ? `SELECT murid_id, status FROM absensi_quran WHERE jadwal_quran_id IN (${placeholdersJadwal}) AND tanggal = ?`
            : `SELECT murid_id, status FROM absensi_kegiatan WHERE kegiatan_id IN (${placeholdersJadwal}) AND tanggal = ?`;
          const [rows] = await pool.execute<RowDataPacket[]>(fallbackQuery, [...siblingJadwalIds, targetDate]);
          existingRows = rows;
        } catch (_) {}
      }

      (existingRows || []).forEach(r => {
        const rawSt = (r.status || '').toString().trim().toLowerCase();
        if (rawSt === 'izin') existingMap[r.murid_id] = 'izin';
        else if (rawSt === 'sakit') existingMap[r.murid_id] = 'sakit';
        else if (rawSt === 'alpha' || rawSt === 'alpa' || rawSt === '') existingMap[r.murid_id] = 'alpha';
        else existingMap[r.murid_id] = 'hadir';

        if (r.keterangan) {
          existingKeteranganMap[r.murid_id] = r.keterangan;
        }
      });
    }

    let lokasiTarget: { lat: number; lng: number; radius: number } | null = null;
    let waTemplateWali: string | null = null;
    try {
      const [settingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan IN ("lat_pesantren", "lng_pesantren", "radius_absen", "wa_template_wali")'
      );
      const settingsMap: Record<string, string> = {};
      settingRows.forEach(r => { settingsMap[r.nama_pengaturan] = r.nilai; });

      waTemplateWali = settingsMap['wa_template_wali'] || null;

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
      console.warn('Error fetching pesantren location settings in quick verify:', e);
    }

    return NextResponse.json({
      success: true,
      data: {
        guru_id,
        guru_nama,
        badal_id: badal_id || null,
        badal_nama: badal_nama || null,
        tipe,
        date: targetDate,
        jadwal: jadwalDetail,
        murid: muridList,
        existingAbsensi: existingMap,
        existingKeterangan: existingKeteranganMap,
        lokasiTarget,
        wa_template_wali: waTemplateWali
      }
    });
  } catch (error: any) {
    console.error('Error quick verify:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
