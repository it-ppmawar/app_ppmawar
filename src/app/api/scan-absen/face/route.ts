import { NextResponse } from 'next/server';
import { NextRequest } from 'next/server';
import { requireAttendanceOperator } from '@/lib/auth/attendanceAuth';
import db from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import {
  ensureAbsensiUniqueKeys,
  recordKamarAttendance,
  recordStudentAttendance,
} from '@/lib/db/ensureAbsensiUniqueKeys';
import { recordScanAbsenLog } from '@/lib/db/ensureLogScanAbsenDB';

function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const rad = Math.PI / 180;
  const phi1 = lat1 * rad;
  const phi2 = lat2 * rad;
  const deltaPhi = (lat2 - lat1) * rad;
  const deltaLambda = (lon2 - lon1) * rad;
  const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
            Math.cos(phi1) * Math.cos(phi2) *
            Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * POST /api/scan-absen/face
 * Body: { murid_id: number, selectedSchedule: string, userLat?: number, userLng?: number }
 *
 * Merekam absensi santri yang sudah diidentifikasi via Face AI.
 * Logika absensi identik dengan /api/scan-absen, namun lookup via murid_id
 * (bukan barcode), karena identifikasi wajah sudah terjadi di sisi klien.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAttendanceOperator(request);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.message, message: auth.message },
        { status: auth.status }
      );
    }

    const { murid_id, selectedSchedule, userLat, userLng } = await request.json();
    const operatorName = String(auth.user?.nama || auth.user?.real_name || auth.user?.username || 'Operator');
    const operatorId = Number(auth.user?.userId || auth.user?.id) || null;

    if (!murid_id || isNaN(Number(murid_id))) {
      return NextResponse.json({ success: false, message: 'murid_id tidak valid.' }, { status: 400 });
    }

    const nowObj = new Date();
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(nowObj);
    const now = new Date().toLocaleTimeString('sv-SE', { timeZone: 'Asia/Jakarta', hour12: false });

    const hariIni = new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' }).format(nowObj);
    const hariMap: Record<string, string> = {
      'Senin': 'Senin', 'Selasa': 'Selasa', 'Rabu': 'Rabu', 'Kamis': 'Kamis',
      'Jumat': 'Jumat', 'Sabtu': 'Sabtu', 'Minggu': 'Ahad', 'Ahad': 'Ahad'
    };
    const hariDB = hariMap[hariIni] || hariIni;

    // ── Ambil pengaturan sistem (waktu tenggang, mulai, lokasi GPS, mode libur, dan opsi absensi kamar) ──
    const [settingRows] = await db.query<RowDataPacket[]>(
      `SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis
       WHERE nama_pengaturan IN ('waktu_tenggang_absensi', 'waktu_mulai_absensi', 'lat_pesantren', 'lng_pesantren', 'radius_absen', 'gps_scan_absen_wajib', 'mode_libur', 'scan_absen_kamar_otomatis')`
    );
    const settingMap: Record<string, string> = {};
    for (const row of settingRows) settingMap[row.nama_pengaturan] = row.nilai;

    // Cek Mode Libur terlebih dahulu
    const isModeLibur = settingMap['mode_libur'] === '1' || settingMap['mode_libur'] === 'true';
    if (isModeLibur) {
      await recordScanAbsenLog(db, {
        tanggal: today,
        waktuScan: now,
        tipeSubjek: 'santri',
        muridId: Number(murid_id) || null,
        nama: 'Scan Wajah saat Mode Libur',
        metode: 'face',
        targetKategori: selectedSchedule || 'otomatis',
        jadwalRingkasan: 'Mode Libur aktif',
        status: 'MODE_LIBUR',
        pesan: 'Mode Libur sedang aktif.',
        operator: operatorName,
        operatorId,
      });
      return NextResponse.json({
        success: false,
        status: 'MODE_LIBUR',
        message: 'Mode Libur sedang aktif. Pencatatan absensi melalui Face AI ditangguhkan sementara.',
      }, { status: 403 });
    }

    const isScanKamarEnabled = settingMap['scan_absen_kamar_otomatis'] === '1' || settingMap['scan_absen_kamar_otomatis'] === 'true';

    // Validasi Smart GPS jika diwajibkan
    const isGpsRequired = settingMap['gps_scan_absen_wajib'] === '1' ||
      (settingMap['gps_scan_absen_wajib'] !== '0' && !!settingMap['lat_pesantren'] && !!settingMap['lng_pesantren']);
    const targetLat = parseFloat((settingMap['lat_pesantren'] || '').toString().replace(',', '.').trim());
    const targetLng = parseFloat((settingMap['lng_pesantren'] || '').toString().replace(',', '.').trim());
    const maxRadius = parseFloat((settingMap['radius_absen'] || '').toString().replace(',', '.').trim());

    if (isGpsRequired && !isNaN(targetLat) && !isNaN(targetLng) && !isNaN(maxRadius) && maxRadius > 0) {
      const uLat = parseFloat((userLat ?? '').toString().replace(',', '.').trim());
      const uLng = parseFloat((userLng ?? '').toString().replace(',', '.').trim());

      if (isNaN(uLat) || isNaN(uLng)) {
        return NextResponse.json({
          success: false,
          message: 'Absensi Ditolak: Lokasi GPS perangkat Anda belum terdeteksi atau izin belum diberikan. Aktifkan GPS untuk melakukan scan.'
        }, { status: 400 });
      }

      const distanceMeters = calculateDistanceMeters(uLat, uLng, targetLat, targetLng);
      if (distanceMeters > maxRadius) {
        const distText = distanceMeters >= 1000 
          ? `${(distanceMeters / 1000).toFixed(2)} km` 
          : `${Math.round(distanceMeters)} meter`;
        const radiusText = maxRadius >= 1000 
          ? `${(maxRadius / 1000).toFixed(1)} km` 
          : `${Math.round(maxRadius)} meter`;
        return NextResponse.json({
          success: false,
          message: `Absensi Ditolak: Perangkat terdeteksi di luar radius pesantren (${distText} dari pesantren, batas: ${radiusText}).`
        }, { status: 403 });
      }
    }

    // ── Ambil data santri dari DB ──────────────────────────────────
    const [muridRows] = await db.query<RowDataPacket[]>(
      `SELECT m.murid_id, m.nama, m.nis, m.foto, m.kelas_madin_id, m.kelas_madin_2_id, m.kelas_quran_id, m.kamar_id, k.nama_kamar, k.nama_asrama
       FROM murid m
       LEFT JOIN kamar k ON m.kamar_id = k.kamar_id
       WHERE m.murid_id = ?`,
      [Number(murid_id)]
    );

    if (muridRows.length === 0) {
      return NextResponse.json({
        success: false,
        message: 'Santri tidak ditemukan di database.'
      }, { status: 404 });
    }

    const murid = muridRows[0];
    const uniqueKeys = await ensureAbsensiUniqueKeys(db);
    const newlyRecorded: string[] = [];
    const alreadyHadir: string[] = [];
    const preservedIzinSakit: string[] = [];
    const inactiveNotes: string[] = [];
    let kamarOutcome: 'masuk' | 'update_keluar' | null = null;

    const waktuTenggangJam = !isNaN(parseFloat(settingMap['waktu_tenggang_absensi']))
      ? parseFloat(settingMap['waktu_tenggang_absensi']) : 2;
    const waktuMulaiMenit = !isNaN(parseFloat(settingMap['waktu_mulai_absensi']))
      ? parseFloat(settingMap['waktu_mulai_absensi']) : 30;

    const parseTimeToSec = (tStr: string) => {
      const normalized = String(tStr || '').replace('.', ':');
      const [h, m, s] = normalized.split(':').map(Number);
      return (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
    };
    const fmtSecsHHMM = (secs: number) => {
      const safe = ((Math.floor(secs) % 86400) + 86400) % 86400;
      const hh = String(Math.floor(safe / 3600)).padStart(2, '0');
      const mm = String(Math.floor((safe % 3600) / 60)).padStart(2, '0');
      return `${hh}:${mm}`;
    };
    const nowSecs = parseTimeToSec(now);
    const tenggangSecs = waktuTenggangJam * 3600;

    const targetCategory = selectedSchedule || 'otomatis';

    const pushAttendanceOutcome = (
      label: string,
      res: Awaited<ReturnType<typeof recordStudentAttendance>>
    ) => {
      if (res.outcome === 'recorded') {
        newlyRecorded.push(label);
      } else if (res.outcome === 'already_hadir') {
        alreadyHadir.push(label);
      } else {
        preservedIzinSakit.push(`${label} (${res.existingStatus})`);
      }
    };

    // ── A. Absensi Kamar (Opsional — hanya tercatat jika toggle pengaturan aktif) ──
    if (isScanKamarEnabled && murid.kamar_id) {
      kamarOutcome = await recordKamarAttendance(db, {
        kamarId: murid.kamar_id,
        muridId: murid.murid_id,
        tanggal: today,
        waktu: now,
        hasUniqueKey: uniqueKeys.absensi_kamar,
      });
    }

    // ── B. Kegiatan Asrama & Pesantren ─────────────────────────────
    if (targetCategory === 'kegiatan' || targetCategory === 'otomatis' || targetCategory === '') {
      const [allKegiatan] = await db.query<RowDataPacket[]>(
        'SELECT kegiatan_id, nama_kegiatan, jam_mulai, jam_selesai FROM jadwal_kegiatan WHERE hari = ? AND (kamar_id = ? OR kamar_id IS NULL)',
        [hariDB, murid.kamar_id]
      );
      if (allKegiatan.length > 0) {
        for (const k of allKegiatan) {
          const mulaiSecs = parseTimeToSec(k.jam_mulai);
          const selesaiSecs = parseTimeToSec(k.jam_selesai);
          const earlySecs = mulaiSecs - waktuMulaiMenit * 60;
          const lateSecs = selesaiSecs + tenggangSecs;

          if (nowSecs >= earlySecs && nowSecs <= lateSecs) {
            // 1. Inisialisasi teman sekamar/kegiatan yang belum scan sebagai Alpha (Scoped Auto-Alpa)
            await db.query(
              `INSERT IGNORE INTO absensi_kegiatan (kegiatan_id, murid_id, tanggal, status, keterangan)
               SELECT ?, m2.murid_id, ?, 'Alpha', 'Belum Scan'
               FROM murid m2
               WHERE (m2.kamar_id = ? OR ? IS NULL)
                 AND m2.murid_id != ?
                 AND NOT EXISTS (
                   SELECT 1 FROM absensi_kegiatan a2 
                   WHERE a2.kegiatan_id = ? AND a2.murid_id = m2.murid_id AND a2.tanggal = ?
                 )`,
              [k.kegiatan_id, today, murid.kamar_id, murid.kamar_id, murid.murid_id, k.kegiatan_id, today]
            );

            // 2. Tandai santri yang melakukan scan sebagai Hadir (tanpa duplikat & tanpa menimpa Hadir/Izin/Sakit)
            const outcome = await recordStudentAttendance(db, {
              table: 'absensi_kegiatan',
              schedId: k.kegiatan_id,
              muridId: murid.murid_id,
              tanggal: today,
              keterangan: 'Face AI',
              hasUniqueKey: uniqueKeys.absensi_kegiatan,
            });
            pushAttendanceOutcome(`Kegiatan "${k.nama_kegiatan}"`, outcome);
          } else if (nowSecs > lateSecs) {
            inactiveNotes.push(`⛔ Kegiatan "${k.nama_kegiatan}": waktu absen telah lewat (batas ${fmtSecsHHMM(lateSecs)} WIB)`);
          } else if (nowSecs < earlySecs) {
            inactiveNotes.push(`⏱️ Kegiatan "${k.nama_kegiatan}": belum dibuka (buka ${fmtSecsHHMM(earlySecs)} WIB)`);
          }
        }
      } else if (targetCategory === 'kegiatan') {
        inactiveNotes.push('Tidak ada jadwal kegiatan terdaftar hari ini.');
      }
    }

    // ── C. Madrasah Diniyah (Madin) — mendukung kelas_madin_id & kelas_madin_2_id ──
    if (targetCategory === 'madin' || targetCategory === 'otomatis' || targetCategory === '') {
      const madinKelasIds = [murid.kelas_madin_id, murid.kelas_madin_2_id].filter(Boolean);
      if (madinKelasIds.length > 0) {
        const placeholders = madinKelasIds.map(() => '?').join(',');
        const [allMadin] = await db.query<RowDataPacket[]>(
          `SELECT j.jadwal_id, j.mata_pelajaran, j.jam_mulai, j.jam_selesai, j.kelas_madin_id
           FROM jadwal_madin j
           WHERE j.kelas_madin_id IN (${placeholders}) AND j.hari = ?`,
          [...madinKelasIds, hariDB]
        );
        if (allMadin.length > 0) {
          for (const m of allMadin) {
            const mulaiSecs = parseTimeToSec(m.jam_mulai);
            const selesaiSecs = parseTimeToSec(m.jam_selesai);
            const earlySecs = mulaiSecs - waktuMulaiMenit * 60;
            const lateSecs = selesaiSecs + tenggangSecs;

            if (nowSecs >= earlySecs && nowSecs <= lateSecs) {
              // 1. Inisialisasi santri sekelas Madin yang belum scan sebagai Alpha (Scoped Auto-Alpa)
              await db.query(
                `INSERT IGNORE INTO absensi (jadwal_madin_id, murid_id, tanggal, status, keterangan)
                 SELECT ?, m2.murid_id, ?, 'Alpha', 'Belum Scan'
                 FROM murid m2
                 WHERE (m2.kelas_madin_id = ? OR m2.kelas_madin_2_id = ?)
                   AND m2.murid_id != ?
                   AND NOT EXISTS (
                     SELECT 1 FROM absensi a2 
                     WHERE a2.jadwal_madin_id = ? AND a2.murid_id = m2.murid_id AND a2.tanggal = ?
                   )`,
                [m.jadwal_id, today, m.kelas_madin_id, m.kelas_madin_id, murid.murid_id, m.jadwal_id, today]
              );

              // 2. Tandai santri yang melakukan scan sebagai Hadir (tanpa duplikat & tanpa menimpa Hadir/Izin/Sakit)
              const outcome = await recordStudentAttendance(db, {
                table: 'absensi',
                schedId: m.jadwal_id,
                muridId: murid.murid_id,
                tanggal: today,
                keterangan: 'Face AI',
                hasUniqueKey: uniqueKeys.absensi,
              });
              pushAttendanceOutcome(`Madin (${m.mata_pelajaran})`, outcome);
            } else if (nowSecs > lateSecs) {
              inactiveNotes.push(`⛔ Madin "${m.mata_pelajaran}": waktu absen telah lewat (batas ${fmtSecsHHMM(lateSecs)} WIB)`);
            } else if (nowSecs < earlySecs) {
              inactiveNotes.push(`⏱️ Madin "${m.mata_pelajaran}": belum dibuka (buka ${fmtSecsHHMM(earlySecs)} WIB)`);
            }
          }
        } else if (targetCategory === 'madin') {
          inactiveNotes.push('Tidak ada pelajaran Madin terdaftar hari ini.');
        }
      } else if (targetCategory === 'madin') {
        inactiveNotes.push('Santri belum terdaftar di kelas Madin.');
      }
    }

    // ── D. Madrasah Al-Qur'an (MQ) ────────────────────────────────
    if (targetCategory === 'quran' || targetCategory === 'otomatis' || targetCategory === '') {
      if (murid.kelas_quran_id) {
        const [allQuran] = await db.query<RowDataPacket[]>(
          'SELECT j.id as jadwal_id, j.mata_pelajaran, j.jam_mulai, j.jam_selesai FROM jadwal_quran j WHERE j.kelas_quran_id = ? AND j.hari = ?',
          [murid.kelas_quran_id, hariDB]
        );
        if (allQuran.length > 0) {
          for (const q of allQuran) {
            const mulaiSecs = parseTimeToSec(q.jam_mulai);
            const selesaiSecs = parseTimeToSec(q.jam_selesai);
            const earlySecs = mulaiSecs - waktuMulaiMenit * 60;
            const lateSecs = selesaiSecs + tenggangSecs;

            if (nowSecs >= earlySecs && nowSecs <= lateSecs) {
              // 1. Inisialisasi santri sekelas Quran yang belum scan sebagai Alpha (Scoped Auto-Alpa)
              await db.query(
                `INSERT IGNORE INTO absensi_quran (jadwal_quran_id, murid_id, tanggal, status, keterangan)
                 SELECT ?, m2.murid_id, ?, 'Alpha', 'Belum Scan'
                 FROM murid m2
                 WHERE m2.kelas_quran_id = ?
                   AND m2.murid_id != ?
                   AND NOT EXISTS (
                     SELECT 1 FROM absensi_quran a2 
                     WHERE a2.jadwal_quran_id = ? AND a2.murid_id = m2.murid_id AND a2.tanggal = ?
                   )`,
                [q.jadwal_id, today, murid.kelas_quran_id, murid.murid_id, q.jadwal_id, today]
              );

              // 2. Tandai santri yang melakukan scan sebagai Hadir (tanpa duplikat & tanpa menimpa Hadir/Izin/Sakit)
              const outcome = await recordStudentAttendance(db, {
                table: 'absensi_quran',
                schedId: q.jadwal_id,
                muridId: murid.murid_id,
                tanggal: today,
                keterangan: 'Face AI',
                hasUniqueKey: uniqueKeys.absensi_quran,
              });
              pushAttendanceOutcome(`MQ (${q.mata_pelajaran})`, outcome);
            } else if (nowSecs > lateSecs) {
              inactiveNotes.push(`⛔ MQ "${q.mata_pelajaran}": waktu absen telah lewat (batas ${fmtSecsHHMM(lateSecs)} WIB)`);
            } else if (nowSecs < earlySecs) {
              inactiveNotes.push(`⏱️ MQ "${q.mata_pelajaran}": belum dibuka (buka ${fmtSecsHHMM(earlySecs)} WIB)`);
            }
          }
        } else if (targetCategory === 'quran') {
          inactiveNotes.push('Tidak ada pelajaran MQ terdaftar hari ini.');
        }
      } else if (targetCategory === 'quran') {
        inactiveNotes.push('Santri belum terdaftar di kelas MQ.');
      }
    }

    const kamarLabel = kamarOutcome === 'masuk'
      ? 'Absensi kamar (Masuk)'
      : kamarOutcome === 'update_keluar'
      ? 'Absensi kamar (perbarui waktu keluar)'
      : null;

    if (newlyRecorded.length > 0) {
      const lines: string[] = [`✅ ${murid.nama} (${murid.nis})`];
      if (kamarLabel) lines.push(`${kamarLabel} & ${newlyRecorded.join(', ')} berhasil dicatat via Face AI pada ${now}!`);
      else lines.push(`${newlyRecorded.join(', ')} berhasil dicatat via Face AI pada ${now}!`);

      if (alreadyHadir.length > 0) {
        lines.push(`ℹ️ Sudah tercatat hadir sebelumnya: ${alreadyHadir.join(', ')}`);
      }
      if (preservedIzinSakit.length > 0) {
        lines.push(`⚠️ Tidak ditimpa (status tercatat): ${preservedIzinSakit.join(', ')}`);
      }

      await recordScanAbsenLog(db, {
        tanggal: today,
        waktuScan: now,
        tipeSubjek: 'santri',
        muridId: murid.murid_id,
        nama: murid.nama,
        nis: murid.nis,
        kamar: murid.nama_kamar || null,
        asrama: murid.nama_asrama || null,
        foto: murid.foto || null,
        metode: 'face',
        targetKategori: targetCategory,
        jadwalRingkasan: kamarLabel ? `${kamarLabel}, ${newlyRecorded.join(', ')}` : newlyRecorded.join(', '),
        status: 'BERHASIL',
        pesan: lines.slice(1).join(' | '),
        operator: operatorName,
        operatorId,
      });

      return NextResponse.json({
        success: true,
        status: 'BERHASIL',
        message: lines.join('\n'),
        nama: murid.nama,
        nis: murid.nis,
        foto: murid.foto || null,
      });
    }

    if (preservedIzinSakit.length > 0 && alreadyHadir.length === 0) {
      const lines: string[] = [
        `⚠️ ${murid.nama} (${murid.nis})`,
        `Status tercatat: ${preservedIzinSakit.join(', ')}.`,
        'Data tidak ditimpa otomatis agar status Izin/Sakit tetap aman. Ubah lewat Absen Manual jika perlu konfirmasi.',
      ];
      if (kamarLabel) lines.push(`(${kamarLabel} tercatat karena opsi otomatis kamar aktif.)`);

      await recordScanAbsenLog(db, {
        tanggal: today,
        waktuScan: now,
        tipeSubjek: 'santri',
        muridId: murid.murid_id,
        nama: murid.nama,
        nis: murid.nis,
        kamar: murid.nama_kamar || null,
        asrama: murid.nama_asrama || null,
        foto: murid.foto || null,
        metode: 'face',
        targetKategori: targetCategory,
        jadwalRingkasan: preservedIzinSakit.join(', '),
        status: 'IZIN_SAKIT',
        pesan: 'Status Izin/Sakit dijaga tidak tertimpa.',
        operator: operatorName,
        operatorId,
      });

      return NextResponse.json({
        success: false,
        status: 'IZIN_SAKIT',
        message: lines.join('\n'),
        nama: murid.nama,
        nis: murid.nis,
        foto: murid.foto || null,
      });
    }

    if (alreadyHadir.length > 0) {
      const lines: string[] = [
        `ℹ️ ${murid.nama} (${murid.nis})`,
        `Sudah tercatat hadir pada:\n• ${alreadyHadir.join('\n• ')}`,
        'Data tidak dicatat ganda.',
      ];
      if (preservedIzinSakit.length > 0) {
        lines.push(`⚠️ Status tetap dijaga: ${preservedIzinSakit.join(', ')}`);
      }
      if (kamarLabel) lines.push(`(${kamarLabel} diperbarui.)`);

      await recordScanAbsenLog(db, {
        tanggal: today,
        waktuScan: now,
        tipeSubjek: 'santri',
        muridId: murid.murid_id,
        nama: murid.nama,
        nis: murid.nis,
        kamar: murid.nama_kamar || null,
        asrama: murid.nama_asrama || null,
        foto: murid.foto || null,
        metode: 'face',
        targetKategori: targetCategory,
        jadwalRingkasan: alreadyHadir.join(', '),
        status: 'SUDAH_ABSEN',
        pesan: 'Sudah tercatat hadir sebelumnya.',
        operator: operatorName,
        operatorId,
      });

      return NextResponse.json({
        success: false,
        status: 'SUDAH_ABSEN',
        message: lines.join('\n'),
        nama: murid.nama,
        nis: murid.nis,
        foto: murid.foto || null,
      });
    }

    if (kamarLabel) {
      const lines: string[] = [
        `✅ ${murid.nama} (${murid.nis})`,
        `${kamarLabel} berhasil dicatat via Face AI pada ${now}.`,
      ];
      if (inactiveNotes.length > 0) {
        lines.push(inactiveNotes.slice(0, 3).join('\n'));
      }
      await recordScanAbsenLog(db, {
        tanggal: today,
        waktuScan: now,
        tipeSubjek: 'santri',
        muridId: murid.murid_id,
        nama: murid.nama,
        nis: murid.nis,
        kamar: murid.nama_kamar || null,
        asrama: murid.nama_asrama || null,
        foto: murid.foto || null,
        metode: 'face',
        targetKategori: targetCategory,
        jadwalRingkasan: kamarLabel,
        status: 'BERHASIL',
        pesan: inactiveNotes.slice(0, 2).join(' | ') || kamarLabel,
        operator: operatorName,
        operatorId,
      });
      return NextResponse.json({
        success: true,
        status: 'BERHASIL',
        message: lines.join('\n'),
        nama: murid.nama,
        nis: murid.nis,
        foto: murid.foto || null,
      });
    }

    const noScheduleLines: string[] = [
      `Tidak ada jadwal aktif saat ini untuk ${murid.nama} (${murid.nis}).`,
    ];
    if (inactiveNotes.length > 0) {
      noScheduleLines.push(inactiveNotes.slice(0, 4).join('\n'));
    } else {
      noScheduleLines.push('Tidak ada jadwal yang terdaftar hari ini pada kategori yang dipilih.');
    }

    await recordScanAbsenLog(db, {
      tanggal: today,
      waktuScan: now,
      tipeSubjek: 'santri',
      muridId: murid.murid_id,
      nama: murid.nama,
      nis: murid.nis,
      kamar: murid.nama_kamar || null,
      asrama: murid.nama_asrama || null,
      foto: murid.foto || null,
      metode: 'face',
      targetKategori: targetCategory,
      jadwalRingkasan: 'Tidak ada jadwal aktif',
      status: 'TIDAK_ADA_JADWAL',
      pesan: inactiveNotes.slice(0, 2).join(' | ') || 'Tidak ada jadwal aktif pada kategori yang dipilih.',
      operator: operatorName,
      operatorId,
    });

    return NextResponse.json({
      success: false,
      status: 'TIDAK_ADA_JADWAL',
      message: noScheduleLines.join('\n'),
      nama: murid.nama,
      nis: murid.nis,
      foto: murid.foto || null,
    });

  } catch (error: any) {
    console.error('API scan-absen/face Error:', error);
    return NextResponse.json(
      { success: false, message: 'Terjadi kesalahan server: ' + error.message },
      { status: 500 }
    );
  }
}
