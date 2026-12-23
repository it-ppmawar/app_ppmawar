import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { isAbsensiGuruWaktuDateTime } from '@/lib/db/absensiGuruTime';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const noCacheHeaders = {
  'Cache-Control': 'no-store, max-age=0, must-revalidate',
  'Pragma': 'no-cache',
  'Expires': '0',
};

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noCacheHeaders });

    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Token invalid' }, { status: 401, headers: noCacheHeaders });

    // Resolve namaAsrama untuk filter gender staff putra/putri
    const { resolveAsrama } = await import('@/lib/auth/resolveAsrama');
    const resolvedAsrama = await resolveAsrama(payload.userId, payload.role, payload.username || '', payload.namaAsrama || null);

    // Tentukan filter gender untuk staff putra/putri
    let genderFilter: string | null = null;
    if (payload.role === 'staff' && resolvedAsrama) {
      const asr = resolvedAsrama.toLowerCase();
      if (asr === 'putra' || asr.includes('putra') || asr.includes('asrama a') || asr === 'a') {
        genderFilter = 'Laki-laki';
      } else if (asr === 'putri' || asr.includes('putri') || asr.includes('asrama b') || asr.includes('asrama c') || asr.includes('asrama d') || asr.includes('asrama e') || asr.includes('asrama f') || ['b', 'c', 'd', 'e', 'f'].includes(asr.trim())) {
        genderFilter = 'Perempuan';
      }
    }
    // Klausa gender filter untuk WHERE atau AND
    const genderWhereJoin = genderFilter ? ` JOIN murid mgf ON mgf.murid_id = a.murid_id AND mgf.jenis_kelamin = '${genderFilter}'` : '';
    const genderWhereJoinAq = genderFilter ? ` JOIN murid mgf ON mgf.murid_id = aq.murid_id AND mgf.jenis_kelamin = '${genderFilter}'` : '';
    const genderWhereJoinAk = genderFilter ? ` JOIN murid mgf ON mgf.murid_id = ak.murid_id AND mgf.jenis_kelamin = '${genderFilter}'` : '';

    const todayStr = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const currentTimeStr = new Date().toLocaleTimeString('sv-SE', { timeZone: 'Asia/Jakarta', hour12: false }); // HH:mm:ss WIB
    const rawDay = new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' }).format(new Date());
    const currentDay = rawDay === 'Minggu' ? 'Ahad' : rawDay;


    // 1. Ambil pengaturan absensi otomatis (Safe try/catch)
    let settings: Record<string, any> = {};
    try {
      const [settingRows] = await pool.execute<RowDataPacket[]>(
        "SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan IN ('absensi_otomatis', 'absensi_otomatis_guru', 'absensi_otomatis_madin', 'absensi_otomatis_quran', 'absensi_otomatis_kegiatan', 'waktu_tenggang', 'waktu_tenggang_absensi', 'mode_libur')"
      );
      settingRows.forEach(r => { settings[r.nama_pengaturan] = r.nilai; });
    } catch (e) {
      console.warn('Pengaturan absensi error:', e);
    }

    const isAutoAbsenGlobal = settings['absensi_otomatis'] === '1' || settings['absensi_otomatis_guru'] === '1' || settings['absensi_otomatis'] === 'true' || settings['absensi_otomatis'] === 1;
    const isAutoAbsenMadin = isAutoAbsenGlobal && (settings['absensi_otomatis_madin'] !== '0');
    const isAutoAbsenQuran = isAutoAbsenGlobal && (settings['absensi_otomatis_quran'] === '1' || settings['absensi_otomatis_quran'] === 'true');
    const isAutoAbsenKegiatan = isAutoAbsenGlobal && (settings['absensi_otomatis_kegiatan'] === '1' || settings['absensi_otomatis_kegiatan'] === 'true');

    const isModeLibur = settings['mode_libur'] === '1' || settings['mode_libur'] === 'true' || settings['mode_libur'] === 1;
    const waktuTenggangHours = parseFloat(settings['waktu_tenggang'] || settings['waktu_tenggang_absensi'] || '2') || 2;

    // Helper untuk konversi HH:mm:ss ke detik
    const parseTimeToSec = (t: string) => {
      if (!t) return 0;
      const [h, m, s] = t.split(':').map(Number);
      return (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
    };
    const currentSecs = parseTimeToSec(currentTimeStr);

    // 2. STATISTIK GURU KEMARIN (Safe try/catch)
    // Gunakan hari kemarin agar data sudah lengkap (bukan hari berjalan yang masih kosong di pagi hari)
    const yesterdayGuruDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const yesterdayGuruStr = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(yesterdayGuruDate);
    const rawYesterdayDay = new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' }).format(yesterdayGuruDate);
    const yesterdayDay = rawYesterdayDay === 'Minggu' ? 'Ahad' : rawYesterdayDay;

    let jadwalGuruRows: RowDataPacket[] = [];
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(`
        SELECT j.jadwal_id, j.guru_id, j.jam_mulai, j.jam_selesai, 'madin' as tipe
        FROM jadwal_madin j WHERE j.hari = ? AND j.guru_id IS NOT NULL AND j.guru_id > 0
        UNION ALL
        SELECT j.id as jadwal_id, j.guru_id, j.jam_mulai, j.jam_selesai, 'quran' as tipe
        FROM jadwal_quran j WHERE j.hari = ? AND j.guru_id IS NOT NULL AND j.guru_id > 0
        UNION ALL
        SELECT j.kegiatan_id as jadwal_id, j.guru_id, j.jam_mulai, j.jam_selesai, 'kegiatan' as tipe
        FROM jadwal_kegiatan j WHERE j.hari = ? AND j.guru_id IS NOT NULL AND j.guru_id > 0
      `, [yesterdayDay, yesterdayDay, yesterdayDay]);
      jadwalGuruRows = rows;
    } catch (e) {
      console.warn('jadwalGuruRows error:', e);
    }

    // 1. Ambil daftar jadwal yang sudah terbukti diajar (santri sudah diabsen) pada tanggal kemarin
    const taughtMadinSet = new Set<number>();
    const taughtQuranSet = new Set<number>();
    const taughtKegiatanSet = new Set<number>();

    try {
      const [mRows]: any = await pool.execute(
        'SELECT DISTINCT jadwal_madin_id FROM absensi WHERE tanggal = ? AND jadwal_madin_id IS NOT NULL AND status = "Hadir"',
        [yesterdayGuruStr]
      );
      (mRows || []).forEach((r: any) => taughtMadinSet.add(Number(r.jadwal_madin_id)));

      const [qRows]: any = await pool.execute(
        'SELECT DISTINCT jadwal_quran_id FROM absensi_quran WHERE tanggal = ? AND jadwal_quran_id IS NOT NULL AND status = "Hadir"',
        [yesterdayGuruStr]
      );
      (qRows || []).forEach((r: any) => taughtQuranSet.add(Number(r.jadwal_quran_id)));

      const [kRows]: any = await pool.execute(
        'SELECT DISTINCT kegiatan_id FROM absensi_kegiatan WHERE tanggal = ? AND kegiatan_id IS NOT NULL AND status = "Hadir"',
        [yesterdayGuruStr]
      );
      (kRows || []).forEach((r: any) => taughtKegiatanSet.add(Number(r.kegiatan_id)));
    } catch (e) {
      console.warn('Error fetching taught schedules:', e);
    }

    // 2. Self-healing database: sinkronkan absensi_guru berdasarkan data pengajaran santri nyata
    try {
      const isWaktuDt = await isAbsensiGuruWaktuDateTime(pool);
      const madinWaktuExpr = isWaktuDt ? "CONCAT(DATE_FORMAT(a.tanggal, '%Y-%m-%d'), ' 19:30:00')" : "'19:30:00'";
      const quranWaktuExpr = isWaktuDt ? "CONCAT(DATE_FORMAT(aq.tanggal, '%Y-%m-%d'), ' 19:30:00')" : "'19:30:00'";
      const kegiatanWaktuExpr = isWaktuDt ? "CONCAT(DATE_FORMAT(ak.tanggal, '%Y-%m-%d'), ' 19:30:00')" : "'19:30:00'";

      // Perbaiki guru yang tercatat Alpha padahal kelasnya sudah diajar (santri diabsen)
      await pool.execute(`
        UPDATE absensi_guru ag
        JOIN jadwal_madin jm ON ag.guru_id = jm.guru_id
        JOIN absensi a ON a.jadwal_madin_id = jm.jadwal_id AND a.tanggal = ag.tanggal AND a.status = 'Hadir'
        SET ag.status = 'Hadir', ag.keterangan = 'Mengajar Kelas (Tersinkronisasi)', ag.is_otomatis = 0, ag.jadwal_madin_id = jm.jadwal_id
        WHERE ag.status = 'Alpha' AND ag.tanggal IN (?, ?)
      `, [yesterdayGuruStr, todayStr]);

      // Masukkan kehadiran guru jika belum ada record sama sekali dan santri terbukti ada yang Hadir
      await pool.execute(`
        INSERT IGNORE INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_madin_id)
        SELECT jm.guru_id, a.tanggal, 'Hadir', 'Mengajar Kelas (Tersinkronisasi)', 0, ${madinWaktuExpr}, MIN(jm.jadwal_id)
        FROM absensi a
        JOIN jadwal_madin jm ON a.jadwal_madin_id = jm.jadwal_id
        LEFT JOIN absensi_guru ag ON ag.guru_id = jm.guru_id AND ag.tanggal = a.tanggal
        WHERE a.tanggal IN (?, ?) AND a.status = 'Hadir' AND jm.guru_id IS NOT NULL AND jm.guru_id > 0 AND ag.absensi_id IS NULL
        GROUP BY jm.guru_id, a.tanggal
      `, [yesterdayGuruStr, todayStr]);

      await pool.execute(`
        UPDATE absensi_guru ag
        JOIN jadwal_quran jq ON ag.guru_id = jq.guru_id
        JOIN absensi_quran aq ON aq.jadwal_quran_id = jq.id AND aq.tanggal = ag.tanggal AND aq.status = 'Hadir'
        SET ag.status = 'Hadir', ag.keterangan = 'Mengajar Al-Quran (Tersinkronisasi)', ag.is_otomatis = 0, ag.jadwal_quran_id = jq.id
        WHERE ag.status = 'Alpha' AND ag.tanggal IN (?, ?)
      `, [yesterdayGuruStr, todayStr]);

      await pool.execute(`
        INSERT IGNORE INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_quran_id)
        SELECT jq.guru_id, aq.tanggal, 'Hadir', 'Mengajar Al-Quran (Tersinkronisasi)', 0, ${quranWaktuExpr}, MIN(jq.id)
        FROM absensi_quran aq
        JOIN jadwal_quran jq ON aq.jadwal_quran_id = jq.id
        LEFT JOIN absensi_guru ag ON ag.guru_id = jq.guru_id AND ag.tanggal = aq.tanggal
        WHERE aq.tanggal IN (?, ?) AND aq.status = 'Hadir' AND jq.guru_id IS NOT NULL AND jq.guru_id > 0 AND ag.absensi_id IS NULL
        GROUP BY jq.guru_id, aq.tanggal
      `, [yesterdayGuruStr, todayStr]);

      await pool.execute(`
        UPDATE absensi_guru ag
        JOIN jadwal_kegiatan jk ON ag.guru_id = jk.guru_id
        JOIN absensi_kegiatan ak ON ak.kegiatan_id = jk.kegiatan_id AND ak.tanggal = ag.tanggal AND ak.status = 'Hadir'
        SET ag.status = 'Hadir', ag.keterangan = 'Mendampingi Kegiatan (Tersinkronisasi)', ag.is_otomatis = 0, ag.kegiatan_id = jk.kegiatan_id
        WHERE ag.status = 'Alpha' AND ag.tanggal IN (?, ?)
      `, [yesterdayGuruStr, todayStr]);

      await pool.execute(`
        INSERT IGNORE INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, kegiatan_id)
        SELECT jk.guru_id, ak.tanggal, 'Hadir', 'Mendampingi Kegiatan (Tersinkronisasi)', 0, ${kegiatanWaktuExpr}, MIN(jk.kegiatan_id)
        FROM absensi_kegiatan ak
        JOIN jadwal_kegiatan jk ON ak.kegiatan_id = jk.kegiatan_id
        LEFT JOIN absensi_guru ag ON ag.guru_id = jk.guru_id AND ag.tanggal = ak.tanggal
        WHERE ak.tanggal IN (?, ?) AND ak.status = 'Hadir' AND jk.guru_id IS NOT NULL AND jk.guru_id > 0 AND ag.absensi_id IS NULL
        GROUP BY jk.guru_id, ak.tanggal
      `, [yesterdayGuruStr, todayStr]);
    } catch (syncErr) {
      console.warn('auto-heal guru absensi notice:', syncErr);
    }

    let absenGuruRows: RowDataPacket[] = [];
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(`
        SELECT ag.guru_id, ag.status, ag.jadwal_madin_id, ag.jadwal_quran_id, ag.kegiatan_id, ag.tanggal
        FROM absensi_guru ag
        WHERE ag.tanggal = ?
      `, [yesterdayGuruStr]);
      absenGuruRows = rows;
    } catch (e) {
      console.warn('absenGuruRows error:', e);
    }

    // Helper kalkulasi statistik guru per kategori jadwal
    const calcCategoryGuruStats = (categoryRows: any[], categoryKey: 'madin' | 'quran' | 'kegiatan') => {
      const distinctIds = Array.from(new Set(categoryRows.map(j => j.guru_id)));
      let hadir = 0, izin = 0, sakit = 0, alpha = 0;

      let isCatAutoActive = false;
      if (categoryKey === 'madin') isCatAutoActive = isAutoAbsenMadin;
      else if (categoryKey === 'quran') isCatAutoActive = isAutoAbsenQuran;
      else if (categoryKey === 'kegiatan') isCatAutoActive = isAutoAbsenKegiatan;

      distinctIds.forEach(gId => {
        // Cek apakah ada jadwal guru ini di kategori ini yang santrinya sudah terdata (kelas terlaksana)
        const teacherSchedules = categoryRows.filter(j => j.guru_id === gId);
        const hasTaughtClass = teacherSchedules.some(j => {
          if (categoryKey === 'madin') return taughtMadinSet.has(Number(j.jadwal_id));
          if (categoryKey === 'quran') return taughtQuranSet.has(Number(j.jadwal_id));
          if (categoryKey === 'kegiatan') return taughtKegiatanSet.has(Number(j.jadwal_id));
          return false;
        });

        const guruAbsens = absenGuruRows.filter(a => a.guru_id === gId);

        let recordedStatus: string | undefined = undefined;
        // Prioritas penentuan status:
        // 1. Izin / Sakit (misalnya izin resmi atau digantikan guru badal)
        if (guruAbsens.some(a => a.status === 'Izin')) recordedStatus = 'Izin';
        else if (guruAbsens.some(a => a.status === 'Sakit')) recordedStatus = 'Sakit';
        // 2. Hadir jika ada record Hadir ATAU jika kelasnya terbukti diajar (santri sudah diabsen)
        else if (guruAbsens.some(a => a.status === 'Hadir') || hasTaughtClass) recordedStatus = 'Hadir';
        // 3. Alpha jika tercatat Alpha dan kelas memang tidak terlaksana
        else if (guruAbsens.some(a => a.status === 'Alpha')) recordedStatus = 'Alpha';
        else if (guruAbsens.length > 0) recordedStatus = guruAbsens[0].status;

        if (recordedStatus === 'Hadir') hadir++;
        else if (recordedStatus === 'Izin') izin++;
        else if (recordedStatus === 'Sakit') sakit++;
        else if (recordedStatus === 'Alpha') alpha++;
        else {
          if (isCatAutoActive && !isModeLibur) {
            alpha++;
          }
        }
      });

      return {
        total: distinctIds.length,
        hadir,
        izin,
        sakit,
        alpha
      };
    };

    const madinGuruSchedules = jadwalGuruRows.filter(j => j.tipe === 'madin');
    const quranGuruSchedules = jadwalGuruRows.filter(j => j.tipe === 'quran');
    const kegiatanGuruSchedules = jadwalGuruRows.filter(j => j.tipe === 'kegiatan');

    const guruMadin = calcCategoryGuruStats(madinGuruSchedules, 'madin');
    const guruQuran = calcCategoryGuruStats(quranGuruSchedules, 'quran');
    const guruKegiatan = calcCategoryGuruStats(kegiatanGuruSchedules, 'kegiatan');

    const allGuruDistinctIds = Array.from(new Set(jadwalGuruRows.map(j => j.guru_id)));
    let overallHadir = 0, overallIzin = 0, overallSakit = 0, overallAlpha = 0;
    allGuruDistinctIds.forEach(gId => {
      const gAbs = absenGuruRows.filter(a => a.guru_id === gId);
      const gSchedules = jadwalGuruRows.filter(j => j.guru_id === gId);
      const hasTaught = gSchedules.some(s => {
        if (s.tipe === 'madin') return taughtMadinSet.has(Number(s.jadwal_id));
        if (s.tipe === 'quran') return taughtQuranSet.has(Number(s.jadwal_id));
        if (s.tipe === 'kegiatan') return taughtKegiatanSet.has(Number(s.jadwal_id));
        return false;
      });

      if (gAbs.some(a => a.status === 'Izin')) overallIzin++;
      else if (gAbs.some(a => a.status === 'Sakit')) overallSakit++;
      else if (gAbs.some(a => a.status === 'Hadir') || hasTaught) overallHadir++;
      else if (gAbs.some(a => a.status === 'Alpha')) overallAlpha++;
      else {
        const hasActiveAutoCat = gSchedules.some(s => {
          if (s.tipe === 'madin') return isAutoAbsenMadin;
          if (s.tipe === 'quran') return isAutoAbsenQuran;
          if (s.tipe === 'kegiatan') return isAutoAbsenKegiatan;
          return false;
        });
        if (hasActiveAutoCat && !isModeLibur) {
          overallAlpha++;
        }
      }
    });
    const guruOverall = {
      total: allGuruDistinctIds.length,
      hadir: overallHadir,
      izin: overallIzin,
      sakit: overallSakit,
      alpha: overallAlpha,
    };
    // Resolve guruId if null for role guru
    let resolvedGuruId = payload.guruId;
    if (payload.role === 'guru' && !resolvedGuruId && payload.userId) {
      try {
        const [uRows]: any = await pool.execute('SELECT guru_id FROM users WHERE id = ? LIMIT 1', [payload.userId]);
        if (uRows && uRows[0]?.guru_id) resolvedGuruId = uRows[0].guru_id;
      } catch (_) {}
    }

    // Filter berbasis role untuk membatasi santri yang tampil di statistik dan kartu terbaru
    let roleConditionMadin = '';
    let roleParamsMadin: any[] = [];
    let roleConditionQuran = '';
    let roleParamsQuran: any[] = [];
    let roleConditionKegiatan = '';
    let roleParamsKegiatan: any[] = [];
    let roleMuridCondition = '';
    let roleMuridParams: any[] = [];

    if (payload.role === 'guru') {
      if (resolvedGuruId) {
        roleConditionMadin = ` AND (
          m.kelas_madin_id IN (SELECT kelas_id FROM kelas_madin WHERE guru_id = ?)
          OR m.kelas_madin_id IN (SELECT kelas_madin_id FROM jadwal_madin WHERE guru_id = ?)
        )`;
        roleParamsMadin = [resolvedGuruId, resolvedGuruId];

        roleConditionQuran = ` AND (
          m.kelas_quran_id IN (SELECT id FROM kelas_quran WHERE guru_id = ?)
          OR m.kelas_quran_id IN (SELECT kelas_quran_id FROM jadwal_quran WHERE guru_id = ?)
        )`;
        roleParamsQuran = [resolvedGuruId, resolvedGuruId];

        roleConditionKegiatan = ` AND m.kamar_id IN (SELECT kamar_id FROM kamar WHERE guru_id = ?)`;
        roleParamsKegiatan = [resolvedGuruId];

        roleMuridCondition = ` AND (
          m.kelas_madin_id IN (SELECT kelas_id FROM kelas_madin WHERE guru_id = ?)
          OR m.kelas_quran_id IN (SELECT id FROM kelas_quran WHERE guru_id = ?)
          OR m.kamar_id IN (SELECT kamar_id FROM kamar WHERE guru_id = ?)
          OR m.kelas_madin_id IN (SELECT kelas_madin_id FROM jadwal_madin WHERE guru_id = ?)
          OR m.kelas_quran_id IN (SELECT kelas_quran_id FROM jadwal_quran WHERE guru_id = ?)
        )`;
        roleMuridParams = [resolvedGuruId, resolvedGuruId, resolvedGuruId, resolvedGuruId, resolvedGuruId];
      } else {
        roleConditionMadin = ' AND 0=1';
        roleConditionQuran = ' AND 0=1';
        roleConditionKegiatan = ' AND 0=1';
        roleMuridCondition = ' AND 0=1';
      }
    } else if (payload.role === 'pengurus_asrama' || payload.role === 'pengasuh') {
      if (resolvedAsrama) {
        const asrCond = ` AND m.kamar_id IN (SELECT kamar_id FROM kamar WHERE nama_asrama = ?)`;
        roleConditionMadin = asrCond;
        roleParamsMadin = [resolvedAsrama];
        roleConditionQuran = asrCond;
        roleParamsQuran = [resolvedAsrama];
        roleConditionKegiatan = asrCond;
        roleParamsKegiatan = [resolvedAsrama];
        roleMuridCondition = asrCond;
        roleMuridParams = [resolvedAsrama];
      } else {
        roleConditionMadin = ' AND 0=1';
        roleConditionQuran = ' AND 0=1';
        roleConditionKegiatan = ' AND 0=1';
        roleMuridCondition = ' AND 0=1';
      }
    } else if (payload.role === 'staff') {
      if (genderFilter) {
        const gCond = ` AND m.jenis_kelamin = ?`;
        roleConditionMadin = gCond;
        roleParamsMadin = [genderFilter];
        roleConditionQuran = gCond;
        roleParamsQuran = [genderFilter];
        roleConditionKegiatan = gCond;
        roleParamsKegiatan = [genderFilter];
        roleMuridCondition = gCond;
        roleMuridParams = [genderFilter];
      }
    } else if (payload.role === 'tamu') {
      roleConditionMadin = ' AND 0=1';
      roleConditionQuran = ' AND 0=1';
      roleConditionKegiatan = ' AND 0=1';
      roleMuridCondition = ' AND 0=1';
    } else if (payload.role !== 'admin') {
      if (payload.muridId) {
        const mCond = ` AND m.murid_id = ?`;
        roleConditionMadin = mCond;
        roleParamsMadin = [payload.muridId];
        roleConditionQuran = mCond;
        roleParamsQuran = [payload.muridId];
        roleConditionKegiatan = mCond;
        roleParamsKegiatan = [payload.muridId];
        roleMuridCondition = mCond;
        roleMuridParams = [payload.muridId];
      } else {
        roleConditionMadin = ' AND 0=1';
        roleConditionQuran = ' AND 0=1';
        roleConditionKegiatan = ' AND 0=1';
        roleMuridCondition = ' AND 0=1';
      }
    }

    // 3. STATISTIK ABSENSI SANTRI KEMARIN (Sinkron dengan hak akses role)
    // Gunakan kemarin agar data sudah lengkap (bukan hari berjalan yang masih kosong di pagi hari)
    let madinStatsRow: any = {};
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(`
        SELECT 
          SUM(CASE WHEN LOWER(a.status) = 'hadir' THEN 1 ELSE 0 END) as hadir,
          SUM(CASE WHEN LOWER(a.status) = 'izin' THEN 1 ELSE 0 END) as izin,
          SUM(CASE WHEN LOWER(a.status) = 'sakit' THEN 1 ELSE 0 END) as sakit,
          SUM(CASE WHEN LOWER(a.status) IN ('alpha', 'alpa') OR a.status = '' OR a.status IS NULL THEN 1 ELSE 0 END) as alpha,
          COUNT(*) as total
        FROM absensi a
        JOIN murid m ON a.murid_id = m.murid_id
        WHERE a.tanggal = ?${roleConditionMadin}
      `, [yesterdayGuruStr, ...roleParamsMadin]);
      madinStatsRow = rows[0] || {};
    } catch (e) {
      console.warn('madinStats error:', e);
    }

    let quranStatsRow: any = {};
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(`
        SELECT 
          SUM(CASE WHEN LOWER(aq.status) = 'hadir' THEN 1 ELSE 0 END) as hadir,
          SUM(CASE WHEN LOWER(aq.status) = 'izin' THEN 1 ELSE 0 END) as izin,
          SUM(CASE WHEN LOWER(aq.status) = 'sakit' THEN 1 ELSE 0 END) as sakit,
          SUM(CASE WHEN LOWER(aq.status) IN ('alpha', 'alpa') OR aq.status = '' OR aq.status IS NULL THEN 1 ELSE 0 END) as alpha,
          COUNT(*) as total
        FROM absensi_quran aq
        JOIN murid m ON aq.murid_id = m.murid_id
        WHERE aq.tanggal = ?${roleConditionQuran}
      `, [yesterdayGuruStr, ...roleParamsQuran]);
      quranStatsRow = rows[0] || {};
    } catch (e) {
      console.warn('quranStats error:', e);
    }

    let kegiatanStatsRow: any = {};
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(`
        SELECT 
          SUM(CASE WHEN LOWER(ak.status) = 'hadir' THEN 1 ELSE 0 END) as hadir,
          SUM(CASE WHEN LOWER(ak.status) = 'izin' THEN 1 ELSE 0 END) as izin,
          SUM(CASE WHEN LOWER(ak.status) = 'sakit' THEN 1 ELSE 0 END) as sakit,
          SUM(CASE WHEN LOWER(ak.status) IN ('alpha', 'alpa') OR ak.status = '' OR ak.status IS NULL THEN 1 ELSE 0 END) as alpha,
          COUNT(*) as total
        FROM absensi_kegiatan ak
        JOIN murid m ON ak.murid_id = m.murid_id
        WHERE ak.tanggal = ?${roleConditionKegiatan}
      `, [yesterdayGuruStr, ...roleParamsKegiatan]);
      kegiatanStatsRow = rows[0] || {};
    } catch (e) {
      console.warn('kegiatanStats error:', e);
    }


    const formatStatObj = (row: any) => {
      const hadir = Number(row?.hadir || 0);
      const izin = Number(row?.izin || 0);
      const sakit = Number(row?.sakit || 0);
      const alpha = Number(row?.alpha || 0);
      const total = hadir + izin + sakit + alpha;

      const calcPct = (val: number) => (total > 0 ? Math.round((val / total) * 100) : 0);

      return {
        total,
        hadir,
        izin,
        sakit,
        alpha,
        hadirPct: calcPct(hadir),
        izinPct: calcPct(izin),
        sakitPct: calcPct(sakit),
        alphaPct: calcPct(alpha),
      };
    };

    // Helper mapper untuk baris santri
    const mapSantriRow = (r: any, sumber: string, defaultStatus: string) => {
      let statusClean = defaultStatus;
      const rawStatus = (r.status || '').toLowerCase();
      if (rawStatus.includes('sakit')) statusClean = 'Sakit';
      else if (rawStatus.includes('izin')) statusClean = 'Izin';
      else if (rawStatus.includes('alph') || rawStatus.includes('alp')) statusClean = 'Alpha';

      let rawTgl = '';
      if (r.tanggal) {
        if (r.tanggal instanceof Date) {
          rawTgl = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(r.tanggal);
        } else {
          const str = String(r.tanggal);
          if (str.includes('T')) {
            const d = new Date(str);
            rawTgl = isNaN(d.getTime()) ? str.slice(0, 10) : new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(d);
          } else {
            rawTgl = str.slice(0, 10);
          }
        }
      }

      return {
        murid_id: r.murid_id,
        nama: r.nama || '-',
        kelas: r.kelas_nama || '-',
        status: statusClean,
        keterangan: r.keterangan || '',
        tanggal: rawTgl,
        sumber,
      };
    };

    // Helper deduplikasi santri per hari agar tidak tampil ganda jika ada >1 jadwal pada hari yang sama
    const deduplicateSantriList = (list: any[]) => {
      const seen = new Map<string, any>();
      for (const item of list) {
        const key = `${item.murid_id || item.nama}_${item.tanggal}`;
        if (!seen.has(key)) {
          seen.set(key, { ...item });
        } else {
          const existing = seen.get(key);
          if (!existing.keterangan && item.keterangan) {
            existing.keterangan = item.keterangan;
          } else if (existing.keterangan && item.keterangan && !existing.keterangan.includes(item.keterangan)) {
            existing.keterangan = `${existing.keterangan}, ${item.keterangan}`;
          }
          if (existing.status === 'Alpha' && item.status !== 'Alpha') {
            existing.status = item.status;
          }
        }
      }
      return Array.from(seen.values());
    };

    // 4. PERIZINAN & PELANGGARAN TERBARU (Hanya hari ini dan kemarin)
    const yesterdayDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const yesterdayStr = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(yesterdayDate);

    const targetDates = [todayStr, yesterdayStr];
    const datePlaceholders = targetDates.map(() => '?').join(', ');
    const queryTargetParams = [...targetDates, ...roleMuridParams];

    let perizinanRows: any[] = [];
    try {
      const [madinRows, quranRows, kegiatanRows, pelanggaranRows] = await Promise.all([
        pool.execute<RowDataPacket[]>(
          `SELECT a.murid_id, m.nama, DATE_FORMAT(a.tanggal, '%Y-%m-%d') as tanggal, a.keterangan, a.status,
                  COALESCE(km.nama_kelas, '-') as kelas_nama
           FROM absensi a 
           JOIN murid m ON a.murid_id = m.murid_id 
           LEFT JOIN kelas_madin km ON m.kelas_madin_id = km.kelas_id
           WHERE LOWER(a.status) IN ('izin', 'sakit') AND a.tanggal IN (${datePlaceholders})${roleMuridCondition}
           ORDER BY a.tanggal DESC, m.nama ASC`,
          queryTargetParams
        ).catch(() => [[] as RowDataPacket[]]),
        pool.execute<RowDataPacket[]>(
          `SELECT aq.murid_id, m.nama, DATE_FORMAT(aq.tanggal, '%Y-%m-%d') as tanggal, aq.keterangan, aq.status,
                  COALESCE(kq.nama_kelas, '-') as kelas_nama
           FROM absensi_quran aq 
           JOIN murid m ON aq.murid_id = m.murid_id 
           LEFT JOIN kelas_quran kq ON m.kelas_quran_id = kq.id
           WHERE LOWER(aq.status) IN ('izin', 'sakit') AND aq.tanggal IN (${datePlaceholders})${roleMuridCondition}
           ORDER BY aq.tanggal DESC, m.nama ASC`,
          queryTargetParams
        ).catch(() => [[] as RowDataPacket[]]),
        pool.execute<RowDataPacket[]>(
          `SELECT ak.murid_id, m.nama, DATE_FORMAT(ak.tanggal, '%Y-%m-%d') as tanggal, ak.keterangan, ak.status,
                  COALESCE(ka.nama_kamar, '-') as kelas_nama
           FROM absensi_kegiatan ak 
           JOIN murid m ON ak.murid_id = m.murid_id 
           LEFT JOIN kamar ka ON m.kamar_id = ka.kamar_id
           WHERE LOWER(ak.status) IN ('izin', 'sakit') AND ak.tanggal IN (${datePlaceholders})${roleMuridCondition}
           ORDER BY ak.tanggal DESC, m.nama ASC`,
          queryTargetParams
        ).catch(() => [[] as RowDataPacket[]]),
        pool.execute<RowDataPacket[]>(
          `SELECT p.pelanggaran_id, p.murid_id, m.nama, DATE_FORMAT(p.tanggal, '%Y-%m-%d') as tanggal, p.deskripsi as keterangan, p.jenis as status,
                  COALESCE(km.nama_kelas, kq.nama_kelas, ka.nama_kamar, '-') as kelas_nama
           FROM pelanggaran p 
           JOIN murid m ON p.murid_id = m.murid_id 
           LEFT JOIN kelas_madin km ON m.kelas_madin_id = km.kelas_id
           LEFT JOIN kelas_quran kq ON m.kelas_quran_id = kq.id
           LEFT JOIN kamar ka ON m.kamar_id = ka.kamar_id
           WHERE (LOWER(p.jenis) LIKE '%izin%' OR LOWER(p.jenis) LIKE '%sakit%') AND p.tanggal IN (${datePlaceholders})${roleMuridCondition}
           ORDER BY p.tanggal DESC, m.nama ASC`,
          queryTargetParams
        ).catch(() => [[] as RowDataPacket[]]),
      ]);

      // Helper sorting berjenjang: Tanggal (Terbaru) -> Status/Jenis -> Kelas -> Abjad Nama
      const sortSantriList = (list: any[]) => {
        const statusOrder: Record<string, number> = { 'Izin': 1, 'Sakit': 2, 'Alpha': 3 };
        return list.sort((a, b) => {
          // 1. Tanggal (Terbaru di paling atas)
          const tglComp = (b.tanggal || '').localeCompare(a.tanggal || '');
          if (tglComp !== 0) return tglComp;

          // 2. Status / Jenis (Izin -> Sakit -> Alpha)
          const orderA = statusOrder[a.status] || 99;
          const orderB = statusOrder[b.status] || 99;
          if (orderA !== orderB) return orderA - orderB;

          // 3. Kelas (Natural sort A-Z dan angka tingkat)
          const kelasComp = (a.kelas || '').localeCompare(b.kelas || '', 'id', { numeric: true, sensitivity: 'base' });
          if (kelasComp !== 0) return kelasComp;

          // 4. Abjad Nama Santri (A-Z)
          return (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });
        });
      };

      perizinanRows = sortSantriList(deduplicateSantriList([
        ...((madinRows[0] || []).map((r: any) => mapSantriRow(r, 'Madin', 'Izin'))),
        ...((quranRows[0] || []).map((r: any) => mapSantriRow(r, "Qur'an", 'Izin'))),
        ...((kegiatanRows[0] || []).map((r: any) => mapSantriRow(r, 'Kegiatan', 'Izin'))),
        ...((pelanggaranRows[0] || []).map((r: any) => mapSantriRow(r, 'Perizinan', 'Izin'))),
      ]));
    } catch (e) {
      console.warn('perizinan query error:', e);
    }

    // 5. PELANGGARAN TERBARU (Rekapitulasi Absensi Alpa + Pelanggaran Ketertiban Lainnya)
    let pelanggaranRows: any[] = [];
    try {
      const [madinRows, quranRows, kegiatanRows, pelanggaranRowsDb] = await Promise.all([
        pool.execute<RowDataPacket[]>(
          `SELECT a.murid_id, m.nama, DATE_FORMAT(a.tanggal, '%Y-%m-%d') as tanggal, a.keterangan, a.status,
                  COALESCE(km.nama_kelas, '-') as kelas_nama
           FROM absensi a 
           JOIN murid m ON a.murid_id = m.murid_id 
           LEFT JOIN kelas_madin km ON m.kelas_madin_id = km.kelas_id
           WHERE (LOWER(a.status) IN ('alpha', 'alpa') OR a.status = '' OR a.status IS NULL) AND a.tanggal IN (${datePlaceholders})${roleMuridCondition}
           ORDER BY a.tanggal DESC, m.nama ASC`,
          queryTargetParams
        ).catch(() => [[] as RowDataPacket[]]),
        pool.execute<RowDataPacket[]>(
          `SELECT aq.murid_id, m.nama, DATE_FORMAT(aq.tanggal, '%Y-%m-%d') as tanggal, aq.keterangan, aq.status,
                  COALESCE(kq.nama_kelas, '-') as kelas_nama
           FROM absensi_quran aq 
           JOIN murid m ON aq.murid_id = m.murid_id 
           LEFT JOIN kelas_quran kq ON m.kelas_quran_id = kq.id
           WHERE (LOWER(aq.status) IN ('alpha', 'alpa') OR aq.status = '' OR aq.status IS NULL) AND aq.tanggal IN (${datePlaceholders})${roleMuridCondition}
           ORDER BY aq.tanggal DESC, m.nama ASC`,
          queryTargetParams
        ).catch(() => [[] as RowDataPacket[]]),
        pool.execute<RowDataPacket[]>(
          `SELECT ak.murid_id, m.nama, DATE_FORMAT(ak.tanggal, '%Y-%m-%d') as tanggal, ak.keterangan, ak.status,
                  COALESCE(ka.nama_kamar, '-') as kelas_nama
           FROM absensi_kegiatan ak 
           JOIN murid m ON ak.murid_id = m.murid_id 
           LEFT JOIN kamar ka ON m.kamar_id = ka.kamar_id
           WHERE (LOWER(ak.status) IN ('alpha', 'alpa') OR ak.status = '' OR ak.status IS NULL) AND ak.tanggal IN (${datePlaceholders})${roleMuridCondition}
           ORDER BY ak.tanggal DESC, m.nama ASC`,
          queryTargetParams
        ).catch(() => [[] as RowDataPacket[]]),
        pool.execute<RowDataPacket[]>(
          `SELECT p.pelanggaran_id, p.murid_id, m.nama, DATE_FORMAT(p.tanggal, '%Y-%m-%d') as tanggal, p.deskripsi as keterangan, p.jenis as status,
                  COALESCE(km.nama_kelas, kq.nama_kelas, ka.nama_kamar, '-') as kelas_nama
           FROM pelanggaran p 
           JOIN murid m ON p.murid_id = m.murid_id 
           LEFT JOIN kelas_madin km ON m.kelas_madin_id = km.kelas_id
           LEFT JOIN kelas_quran kq ON m.kelas_quran_id = kq.id
           LEFT JOIN kamar ka ON m.kamar_id = ka.kamar_id
           WHERE (LOWER(p.jenis) NOT LIKE '%izin%' AND LOWER(p.jenis) NOT LIKE '%sakit%') AND p.tanggal IN (${datePlaceholders})${roleMuridCondition}
           ORDER BY p.tanggal DESC, m.nama ASC`,
          queryTargetParams
        ).catch(() => [[] as RowDataPacket[]]),
      ]);

      const sortPelanggaranList = (list: any[]) => {
        const statusOrder: Record<string, number> = { 'Alpha': 1, 'Alpa': 1, '': 1 };
        return list.sort((a, b) => {
          // 1. Tanggal (Terbaru di paling atas)
          const tglComp = (b.tanggal || '').localeCompare(a.tanggal || '');
          if (tglComp !== 0) return tglComp;

          // 2. Status (Alpha di atas, lainnya / Pelanggaran di bawah)
          const orderA = statusOrder[a.status] ?? 99;
          const orderB = statusOrder[b.status] ?? 99;
          if (orderA !== orderB) return orderA - orderB;

          // 3. Kelas (Natural sort A-Z dan angka tingkat)
          const kelasComp = (a.kelas || '').localeCompare(b.kelas || '', 'id', { numeric: true, sensitivity: 'base' });
          if (kelasComp !== 0) return kelasComp;

          // 4. Abjad Nama Santri (A-Z)
          return (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });
        });
      };

      pelanggaranRows = sortPelanggaranList(deduplicateSantriList([
        ...((madinRows[0] || []).map((r: any) => mapSantriRow(r, 'Madin', 'Alpha'))),
        ...((quranRows[0] || []).map((r: any) => mapSantriRow(r, "Qur'an", 'Alpha'))),
        ...((kegiatanRows[0] || []).map((r: any) => mapSantriRow(r, 'Kegiatan', 'Alpha'))),
        ...((pelanggaranRowsDb[0] || []).map((r: any) => mapSantriRow(r, 'Pelanggaran', r.status || 'Pelanggaran'))),
      ]));
    } catch (e) {
      console.warn('pelanggaran query error:', e);
    }

    return NextResponse.json({
      success: true,
      mode_libur: isModeLibur,
      tanggal: todayStr,
      tanggal_kemarin: yesterdayGuruStr,
      hari: currentDay,
      guru: {
        total: guruOverall,
        madin: guruMadin,
        quran: guruQuran,
        kegiatan: guruKegiatan,
      },
      santri: {
        madin: formatStatObj(madinStatsRow),
        quran: formatStatObj(quranStatsRow),
        kegiatan: formatStatObj(kegiatanStatsRow),
      },
      perizinanTerbaru: (payload.role || '').toLowerCase() === 'tamu' ? [] : perizinanRows,
      pelanggaranTerbaru: (payload.role || '').toLowerCase() === 'tamu' ? [] : pelanggaranRows,
    }, { headers: noCacheHeaders });

  } catch (error: any) {
    console.error('[dashboard/stats] Fatal Error:', error.message);
    return NextResponse.json({
      success: false,
      mode_libur: false,
      error: 'Server error: ' + error.message,
      guru: {
        total: { total: 0, hadir: 0, izin: 0, sakit: 0, alpha: 0 },
        madin: { total: 0, hadir: 0, izin: 0, sakit: 0, alpha: 0 },
        quran: { total: 0, hadir: 0, izin: 0, sakit: 0, alpha: 0 },
        kegiatan: { total: 0, hadir: 0, izin: 0, sakit: 0, alpha: 0 },
      },
      santri: {
        madin: { total: 0, hadir: 0, izin: 0, sakit: 0, alpha: 0, hadirPct: 0, izinPct: 0, sakitPct: 0, alphaPct: 0 },
        quran: { total: 0, hadir: 0, izin: 0, sakit: 0, alpha: 0, hadirPct: 0, izinPct: 0, sakitPct: 0, alphaPct: 0 },
        kegiatan: { total: 0, hadir: 0, izin: 0, sakit: 0, alpha: 0, hadirPct: 0, izinPct: 0, sakitPct: 0, alphaPct: 0 },
      },
      perizinanTerbaru: [],
      pelanggaranTerbaru: []
    }, { status: 200, headers: noCacheHeaders });
  }
}