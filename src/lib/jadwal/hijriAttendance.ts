import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { ensureHijriDB } from '@/lib/ensureHijriDB';
import { getResolvedHijriNow, getWibDateTime } from '@/lib/hijriCalendar';
import {
  buildHijriTargetLabelMap,
  buildStudentWhereForHijriTarget,
  formatHijriTargetLabel,
} from '@/lib/jadwal/resolveEffectiveSchedules';
import { formatWaktuAbsensiGuru, hasAbsensiGuruUniqueDayIndex } from '@/lib/db/absensiGuruTime';

/**
 * Mengambil data absensi santri + info jadwal untuk satu sesi `jadwal_hijriyah`.
 */
export async function getHijriAttendancePayload(jadwalId: number, dateStr?: string) {
  await ensureHijriDB();
  const wibNow = getWibDateTime();
  const targetDate = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : wibNow.dateStr;

  const [jRows] = await pool.execute<RowDataPacket[]>(
    `SELECT jh.*, g.nama AS guru_nama
     FROM jadwal_hijriyah jh
     LEFT JOIN guru g ON jh.guru_id = g.guru_id
     WHERE jh.id = ? LIMIT 1`,
    [jadwalId]
  );
  if (jRows.length === 0) return null;

  const j = jRows[0];
  const targetMaps = await buildHijriTargetLabelMap();
  const targetLabel = formatHijriTargetLabel(j.target_tipe, j.target_id, targetMaps, j.tempat);
  const { whereSql, params, isGuruOnly } = buildStudentWhereForHijriTarget(j.target_tipe, j.target_id);

  // Gunakan jam_mulai agar label tanggal Hijriyah akurat untuk malam & lintas Maghrib
  const jamMulai = String(j.jam_mulai || '19:00').slice(0, 5);
  const { hijri } = await getResolvedHijriNow({ dateStr: targetDate, timeStr: jamMulai });

  let murid: any[] = [];
  if (!isGuruOnly && Number(j.wajib_absen_santri) !== 0) {
    const [mRows] = await pool.query<RowDataPacket[]>(
      `SELECT m.murid_id, m.nis, m.nama, m.nama_panggilan, m.foto, m.nama_wali, m.no_wali, m.no_hp,
              m.alamat, m.jenis_kelamin, k.nama_kamar, km.nama_kelas AS nama_kelas_madin,
              kq.nama_kelas AS nama_kelas_quran
       FROM murid m
       LEFT JOIN kamar k ON m.kamar_id = k.kamar_id
       LEFT JOIN kelas_madin km ON m.kelas_madin_id = km.kelas_id
       LEFT JOIN kelas_quran kq ON m.kelas_quran_id = kq.id
       WHERE ${whereSql}
       ORDER BY m.nama ASC`,
      params
    );
    murid = mRows;
  }

  const [existingRows] = await pool.execute<RowDataPacket[]>(
    `SELECT murid_id, status, keterangan
     FROM absensi_hijriyah
     WHERE jadwal_hijriyah_id = ? AND tanggal = ?`,
    [jadwalId, targetDate]
  );
  const existingMap: Record<number, { status: string; keterangan: string }> = {};
  for (const r of existingRows) {
    const stLower = String(r.status || '').trim().toLowerCase();
    let st = 'Hadir';
    if (stLower === 'izin') st = 'Izin';
    else if (stLower === 'sakit') st = 'Sakit';
    else if (stLower === 'alpha' || stLower === 'alpa' || stLower === '') st = 'Alpha';
    existingMap[Number(r.murid_id)] = { status: st, keterangan: r.keterangan || '' };
  }

  const mappedMurid = murid.map((m) => ({
    ...m,
    nama_kelas: targetLabel,
    status: existingMap[m.murid_id]?.status || 'Alpha',
    keterangan: existingMap[m.murid_id]?.keterangan || '',
  }));

  return {
    jadwal: j,
    targetLabel,
    hijri,
    targetDate,
    murid: mappedMurid,
    sudah_absen: existingRows.length > 0,
    jadwalInfo: {
      mata_pelajaran: j.nama_kegiatan,
      jam_mulai: String(j.jam_mulai || ''),
      jam_selesai: String(j.jam_selesai || ''),
      guru_id: j.guru_id,
      guru_nama: j.guru_nama || 'Pengampu',
      semua_guru: j.guru_nama || 'Pengampu',
      hijri_label: hijri.formattedMalamLatin,
      hari_label: hijri.hariLabelPesantren,
    },
  };
}

/**
 * Menyimpan absensi santri ke `absensi_hijriyah` (tanggal DB tetap Masehi, metadata Hijriyah ikut disimpan)
 * serta mencatat kehadiran guru/pengampu ke `absensi_guru` dengan `jadwal_hijriyah_id`.
 */
export async function saveHijriAttendance(opts: {
  jadwalId: number;
  dateStr?: string;
  absensi: Array<{ murid_id: number; status?: string; keterangan?: string; nama_panggilan?: string | null }>;
  guruId?: number | null;
  badalId?: number | null;
  guruStatus?: string;
  keteranganGuru?: string;
}) {
  await ensureHijriDB();
  const wibNow = getWibDateTime();
  const targetDate = opts.dateStr && /^\d{4}-\d{2}-\d{2}$/.test(opts.dateStr) ? opts.dateStr : wibNow.dateStr;

  const [jRows] = await pool.execute<RowDataPacket[]>(
    'SELECT id, nama_kegiatan, jam_mulai, guru_id, wajib_absen_santri, wajib_absen_guru FROM jadwal_hijriyah WHERE id = ? LIMIT 1',
    [opts.jadwalId]
  );
  if (jRows.length === 0) {
    throw new Error('Jadwal Hijriyah tidak ditemukan');
  }
  const j = jRows[0];
  const jamMulai = String(j.jam_mulai || '19:00').slice(0, 5);
  const { hijri } = await getResolvedHijriNow({ dateStr: targetDate, timeStr: jamMulai });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // 1. Simpan absensi santri (jika bukan guru_only / ada daftar)
    if (Array.isArray(opts.absensi) && opts.absensi.length > 0 && Number(j.wajib_absen_santri) !== 0) {
      await connection.execute(
        'DELETE FROM absensi_hijriyah WHERE jadwal_hijriyah_id = ? AND tanggal = ?',
        [opts.jadwalId, targetDate]
      );

      for (const item of opts.absensi) {
        if (!item.murid_id) continue;
        const stLower = String(item.status || '').trim().toLowerCase();
        let cleanStatus: 'Hadir' | 'Izin' | 'Sakit' | 'Alpha' = 'Hadir';
        if (stLower === 'izin') cleanStatus = 'Izin';
        else if (stLower === 'sakit') cleanStatus = 'Sakit';
        else if (stLower === 'alpha' || stLower === 'alpa' || stLower === '') cleanStatus = 'Alpha';

        await connection.execute(
          `INSERT INTO absensi_hijriyah
             (jadwal_hijriyah_id, murid_id, tanggal, tahun_hijriyah, bulan_hijriyah, tanggal_hijriyah, status, keterangan)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             status = VALUES(status),
             keterangan = VALUES(keterangan),
             tahun_hijriyah = VALUES(tahun_hijriyah),
             bulan_hijriyah = VALUES(bulan_hijriyah),
             tanggal_hijriyah = VALUES(tanggal_hijriyah)`,
          [
            opts.jadwalId,
            item.murid_id,
            targetDate,
            hijri.tahunH,
            hijri.bulanH,
            hijri.tanggalH,
            cleanStatus,
            item.keterangan || '',
          ]
        );

        if (item.nama_panggilan !== undefined) {
          await connection.execute('UPDATE murid SET nama_panggilan = ? WHERE murid_id = ?', [
            item.nama_panggilan || null,
            item.murid_id,
          ]);
        }
      }
    }

    // 2. Sinkronkan absensi guru/pengampu ke absensi_guru
    const effGuruId = opts.guruId || (j.guru_id ? Number(j.guru_id) : null);
    if (effGuruId && Number(j.wajib_absen_guru) !== 0) {
      const hasUniqueDay = await hasAbsensiGuruUniqueDayIndex(connection);
      const waktuAbsensiVal = await formatWaktuAbsensiGuru(connection, targetDate, wibNow.timeStr);
      const statusGuru = opts.guruStatus || 'Hadir';
      const ketGuru = opts.keteranganGuru || `Hijriyah (${hijri.formattedMalamLatin}): ${j.nama_kegiatan}`;

      if (opts.badalId) {
        const [exBadal] = await connection.execute<RowDataPacket[]>(
          hasUniqueDay
            ? 'SELECT absensi_id FROM absensi_guru WHERE guru_id = ? AND tanggal = ? LIMIT 1'
            : 'SELECT absensi_id FROM absensi_guru WHERE guru_id = ? AND tanggal = ? AND jadwal_hijriyah_id = ? LIMIT 1',
          hasUniqueDay ? [opts.badalId, targetDate] : [opts.badalId, targetDate, opts.jadwalId]
        );
        if (exBadal.length > 0) {
          await connection.execute(
            'UPDATE absensi_guru SET status = "Hadir", keterangan = ?, waktu_absensi = ?, jadwal_hijriyah_id = ? WHERE absensi_id = ?',
            [`Badal — ${ketGuru}`, waktuAbsensiVal, opts.jadwalId, exBadal[0].absensi_id]
          );
        } else {
          await connection.execute(
            'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_hijriyah_id) VALUES (?, ?, "Hadir", ?, 0, ?, ?)',
            [opts.badalId, targetDate, `Badal — ${ketGuru}`, waktuAbsensiVal, opts.jadwalId]
          );
        }
      } else {
        const [exGuru] = await connection.execute<RowDataPacket[]>(
          hasUniqueDay
            ? 'SELECT absensi_id FROM absensi_guru WHERE guru_id = ? AND tanggal = ? LIMIT 1'
            : 'SELECT absensi_id FROM absensi_guru WHERE guru_id = ? AND tanggal = ? AND jadwal_hijriyah_id = ? LIMIT 1',
          hasUniqueDay ? [effGuruId, targetDate] : [effGuruId, targetDate, opts.jadwalId]
        );
        if (exGuru.length > 0) {
          await connection.execute(
            'UPDATE absensi_guru SET status = ?, keterangan = ?, is_otomatis = 0, waktu_absensi = ?, jadwal_hijriyah_id = ? WHERE absensi_id = ?',
            [statusGuru, ketGuru, waktuAbsensiVal, opts.jadwalId, exGuru[0].absensi_id]
          );
        } else {
          await connection.execute(
            'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_hijriyah_id) VALUES (?, ?, ?, ?, 0, ?, ?)',
            [effGuruId, targetDate, statusGuru, ketGuru, waktuAbsensiVal, opts.jadwalId]
          );
        }
      }
    }

    await connection.commit();
    return {
      success: true,
      hijri,
      targetDate,
      message: `Absensi Hijriyah (${hijri.formattedMalamLatin}) berhasil disimpan`,
    };
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}
