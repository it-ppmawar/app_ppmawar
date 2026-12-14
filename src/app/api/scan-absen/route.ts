import { NextResponse } from 'next/server';
import { NextRequest } from 'next/server';
import { requireAttendanceOperator } from '@/lib/auth/attendanceAuth';
import db from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { formatWaktuAbsensiGuru } from '@/lib/db/absensiGuruTime';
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

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAttendanceOperator(request);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.message, message: auth.message },
        { status: auth.status }
      );
    }

    const { barcodeData, selectedSchedule, userLat, userLng, metode } = await request.json();
    const scanMethod: 'qr' | 'scanner' = metode === 'scanner' ? 'scanner' : 'qr';
    const operatorName = String(auth.user?.nama || auth.user?.real_name || auth.user?.username || 'Operator');
    const operatorId = Number(auth.user?.userId || auth.user?.id) || null;

    if (!barcodeData) {
      return NextResponse.json({ success: false, message: 'Barcode tidak boleh kosong.' }, { status: 400 });
    }

    const nowObj = new Date();
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(nowObj);
    const now = new Date().toLocaleTimeString('sv-SE', { timeZone: 'Asia/Jakarta', hour12: false }); // HH:mm:ss WIB

    // Pembersihan String QR / Barcode
    const rawCode = String(barcodeData).trim();
    // Ekstrak hanya digit jika QR berisi URL atau prefix
    const digitsOnly = rawCode.replace(/\D/g, '');

    const hariIni = new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' }).format(new Date());
    const hariMap: Record<string, string> = {
      'Senin': 'Senin', 'Selasa': 'Selasa', 'Rabu': 'Rabu', 'Kamis': 'Kamis',
      'Jumat': 'Jumat', 'Sabtu': 'Sabtu', 'Minggu': 'Ahad', 'Ahad': 'Ahad'
    };
    const hariDB = hariMap[hariIni] || hariIni;

    // 1. CARI PEMILIK KARTU DI TABEL MURID (SANTRI LAMA & BARU)
    // Menggunakan pencocokan fleksibel: barcode_id ATAU nis (dengan trim & digits fallback)
    let [muridRows] = await db.query<RowDataPacket[]>(
      `SELECT m.murid_id, m.nama, m.nis, m.barcode_id, m.foto, m.kelas_madin_id, m.kelas_madin_2_id, m.kelas_quran_id, m.kamar_id, k.nama_kamar, k.nama_asrama 
       FROM murid m 
       LEFT JOIN kamar k ON m.kamar_id = k.kamar_id 
       WHERE TRIM(m.barcode_id) = ? OR TRIM(m.nis) = ? OR TRIM(m.barcode_id) = ? OR TRIM(m.nis) = ?`,
      [rawCode, rawCode, digitsOnly, digitsOnly]
    );

    // Fallback jika belum ketemu: cari dengan LIKE jika digit minimal 5 karakter
    if (muridRows.length === 0 && digitsOnly.length >= 5) {
      [muridRows] = await db.query<RowDataPacket[]>(
        `SELECT m.murid_id, m.nama, m.nis, m.barcode_id, m.foto, m.kelas_madin_id, m.kelas_madin_2_id, m.kelas_quran_id, m.kamar_id, k.nama_kamar, k.nama_asrama 
         FROM murid m 
         LEFT JOIN kamar k ON m.kamar_id = k.kamar_id 
         WHERE m.nis LIKE ? OR m.barcode_id LIKE ?`,
        [`%${digitsOnly}%`, `%${digitsOnly}%`]
      );
    }

    // Ambil pengaturan sistem (waktu tenggang, mulai, lokasi GPS, mode libur, dan opsi absensi kamar)
    const [settingRows] = await db.query<RowDataPacket[]>(
      `SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis
       WHERE nama_pengaturan IN ('waktu_tenggang_absensi', 'waktu_mulai_absensi', 'lat_pesantren', 'lng_pesantren', 'radius_absen', 'gps_scan_absen_wajib', 'mode_libur', 'scan_absen_kamar_otomatis')`
    );
    const settingMap: Record<string, string> = {};
    for (const row of settingRows) settingMap[row.nama_pengaturan] = row.nilai;

    // Cek Mode Libur terlebih dahulu
    const isModeLibur = settingMap['mode_libur'] === '1' || settingMap['mode_libur'] === 'true';
    if (isModeLibur) {
      const m = muridRows[0];
      await recordScanAbsenLog(db, {
        tanggal: today,
        waktuScan: now,
        tipeSubjek: m ? 'santri' : 'tidak_dikenal',
        muridId: m?.murid_id || null,
        kodeScan: rawCode,
        nama: m?.nama || 'Scan saat Mode Libur',
        nis: m?.nis || null,
        kamar: m?.nama_kamar || null,
        asrama: m?.nama_asrama || null,
        foto: m?.foto || null,
        metode: scanMethod,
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
        message: 'Mode Libur sedang aktif. Pencatatan absensi melalui scan ditangguhkan sementara.',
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
    const waktuTenggangJam = !isNaN(parseFloat(settingMap['waktu_tenggang_absensi']))
      ? parseFloat(settingMap['waktu_tenggang_absensi'])
      : 2;
    const waktuMulaiMenit = !isNaN(parseFloat(settingMap['waktu_mulai_absensi']))
      ? parseFloat(settingMap['waktu_mulai_absensi'])
      : 30;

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

    if (muridRows.length > 0) {
      const murid = muridRows[0];
      const uniqueKeys = await ensureAbsensiUniqueKeys(db);
      const newlyRecorded: string[] = [];
      const alreadyHadir: string[] = [];
      const preservedIzinSakit: string[] = [];
      const inactiveNotes: string[] = [];
      let kamarOutcome: 'masuk' | 'update_keluar' | null = null;

      // SELF-HEALING / AUTO-PAIRING INSTAN:
      // Jika barcode_id masih NULL/kosong, langsung update barcode_id = nis santri saat ini juga!
      if (!murid.barcode_id || murid.barcode_id.trim() === '') {
        await db.query('UPDATE murid SET barcode_id = ? WHERE murid_id = ?', [murid.nis, murid.murid_id]);
      }

      // A. Absensi Kamar (Opsional — hanya tercatat jika toggle pengaturan aktif)
      if (isScanKamarEnabled && murid.kamar_id) {
        kamarOutcome = await recordKamarAttendance(db, {
          kamarId: murid.kamar_id,
          muridId: murid.murid_id,
          tanggal: today,
          waktu: now,
          hasUniqueKey: uniqueKeys.absensi_kamar,
        });
      }

      // B. KATEGORI JADWAL SESUAI 4 PILIHAN DROPDOWN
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

      // --- 1. KEGIATAN ASRAMA & PESANTREN ---
      if (targetCategory === 'kegiatan' || targetCategory === 'otomatis' || targetCategory === '') {
        const [allKegiatan] = await db.query<RowDataPacket[]>(
          'SELECT kegiatan_id, nama_kegiatan, jam_mulai, jam_selesai FROM jadwal_kegiatan WHERE hari = ? AND (kamar_id = ? OR kamar_id IS NULL)',
          [hariDB, murid.kamar_id]
        );

        if (allKegiatan.length > 0) {
          for (const k of allKegiatan) {
            const mulaiSecs = parseTimeToSec(k.jam_mulai);
            const selesaiSecs = parseTimeToSec(k.jam_selesai);
            const earlySecs = mulaiSecs - waktuMulaiMenit * 60; // Buka waktuMulaiMenit menit sebelum jam mulai
            const lateSecs = selesaiSecs + tenggangSecs; // Toleransi s/d jam_selesai + waktu_tenggang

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
                keterangan: 'Scan Kartu',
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

      // --- 2. MADRASAH DINIYAH (MADIN) ---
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
                // 1. Inisialisasi santri sekelas yang belum scan sebagai Alpha (Scoped Auto-Alpa)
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
                  keterangan: 'Scan Kartu',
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

      // --- 3. MADRASAH AL-QUR'AN (MQ) ---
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
                  keterangan: 'Scan Kartu',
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

      // 1. Minimal satu jadwal aktif baru tercatat Hadir
      if (newlyRecorded.length > 0) {
        const lines: string[] = [`✅ ${murid.nama} (${murid.nis})`];
        if (kamarLabel) lines.push(`${kamarLabel} & ${newlyRecorded.join(', ')} berhasil dicatat!`);
        else lines.push(`${newlyRecorded.join(', ')} berhasil dicatat!`);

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
          kodeScan: rawCode,
          nama: murid.nama,
          nis: murid.nis,
          kamar: murid.nama_kamar || null,
          asrama: murid.nama_asrama || null,
          foto: murid.foto || null,
          metode: scanMethod,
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

      // 2. Tidak ada jadwal baru tercatat, tapi ada jadwal aktif berstatus Izin/Sakit (dijaga tidak tertimpa)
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
          kodeScan: rawCode,
          nama: murid.nama,
          nis: murid.nis,
          kamar: murid.nama_kamar || null,
          asrama: murid.nama_asrama || null,
          foto: murid.foto || null,
          metode: scanMethod,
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

      // 3. Semua jadwal aktif yang cocok sudah tercatat Hadir sebelumnya (scan ganda ramah)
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
          kodeScan: rawCode,
          nama: murid.nama,
          nis: murid.nis,
          kamar: murid.nama_kamar || null,
          asrama: murid.nama_asrama || null,
          foto: murid.foto || null,
          metode: scanMethod,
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

      // 4. Tidak ada jadwal aktif, tetapi opsi absensi kamar otomatis diaktifkan
      if (kamarLabel) {
        const lines: string[] = [
          `✅ ${murid.nama} (${murid.nis})`,
          `${kamarLabel} berhasil dicatat.`,
        ];
        if (inactiveNotes.length > 0) {
          lines.push(inactiveNotes.slice(0, 3).join('\n'));
        }
        await recordScanAbsenLog(db, {
          tanggal: today,
          waktuScan: now,
          tipeSubjek: 'santri',
          muridId: murid.murid_id,
          kodeScan: rawCode,
          nama: murid.nama,
          nis: murid.nis,
          kamar: murid.nama_kamar || null,
          asrama: murid.nama_asrama || null,
          foto: murid.foto || null,
          metode: scanMethod,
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

      // 5. Murni tidak ada jadwal aktif saat ini (dan opsi absensi kamar nonaktif)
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
        kodeScan: rawCode,
        nama: murid.nama,
        nis: murid.nis,
        kamar: murid.nama_kamar || null,
        asrama: murid.nama_asrama || null,
        foto: murid.foto || null,
        metode: scanMethod,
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
    }

    // 2. CARI PEMILIK KARTU DI TABEL GURU / PENGURUS
    const [guruRows] = await db.query<RowDataPacket[]>(
      `SELECT guru_id, nama FROM guru 
       WHERE TRIM(barcode_id) = ? OR TRIM(barcode_id) = ? OR guru_id = ?`,
      [rawCode, digitsOnly, digitsOnly]
    );

    if (guruRows.length > 0) {
      const guru = guruRows[0];

      const [guruAbsen] = await db.query<RowDataPacket[]>(
        'SELECT absensi_id, status FROM absensi_guru WHERE guru_id = ? AND tanggal = ? LIMIT 1',
        [guru.guru_id, today]
      );
      if (guruAbsen.length > 0) {
        const gStatus = String(guruAbsen[0].status || '').trim().toLowerCase();
        if (gStatus === 'izin' || gStatus === 'sakit') {
          await recordScanAbsenLog(db, {
            tanggal: today,
            waktuScan: now,
            tipeSubjek: 'guru',
            guruId: guru.guru_id,
            kodeScan: rawCode,
            nama: guru.nama,
            metode: scanMethod,
            targetKategori: selectedSchedule || 'otomatis',
            jadwalRingkasan: `Guru/Pengurus (${guruAbsen[0].status})`,
            status: 'IZIN_SAKIT',
            pesan: `Status tercatat ${guruAbsen[0].status} hari ini.`,
            operator: operatorName,
            operatorId,
          });
          return NextResponse.json({
            success: false,
            status: 'IZIN_SAKIT',
            message: `⚠️ ${guru.nama} (Guru/Pengurus)\nStatus tercatat ${guruAbsen[0].status} hari ini. Data tidak ditimpa otomatis.`,
            nama: guru.nama,
          });
        }
        if (gStatus !== 'alpha' && gStatus !== 'alpa' && gStatus !== '') {
          await recordScanAbsenLog(db, {
            tanggal: today,
            waktuScan: now,
            tipeSubjek: 'guru',
            guruId: guru.guru_id,
            kodeScan: rawCode,
            nama: guru.nama,
            metode: scanMethod,
            targetKategori: selectedSchedule || 'otomatis',
            jadwalRingkasan: 'Guru/Pengurus',
            status: 'SUDAH_ABSEN',
            pesan: 'Sudah tercatat hadir hari ini.',
            operator: operatorName,
            operatorId,
          });
          return NextResponse.json({
            success: false,
            status: 'SUDAH_ABSEN',
            message: `ℹ️ ${guru.nama} (Guru/Pengurus)\nSudah tercatat hadir hari ini.`,
            nama: guru.nama,
          });
        }
        const waktuAbsensiVal = await formatWaktuAbsensiGuru(db, today, now);
        await db.query(
          'UPDATE absensi_guru SET status = "Hadir", keterangan = "Scan Kartu Mandiri", is_otomatis = 1, waktu_absensi = ? WHERE absensi_id = ?',
          [waktuAbsensiVal, guruAbsen[0].absensi_id]
        );
      } else {
        const waktuAbsensiVal = await formatWaktuAbsensiGuru(db, today, now);
        await db.query(
          'INSERT INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi) VALUES (?, ?, "Hadir", "Scan Kartu Mandiri", 1, ?)',
          [guru.guru_id, today, waktuAbsensiVal]
        );
      }

      await recordScanAbsenLog(db, {
        tanggal: today,
        waktuScan: now,
        tipeSubjek: 'guru',
        guruId: guru.guru_id,
        kodeScan: rawCode,
        nama: guru.nama,
        metode: scanMethod,
        targetKategori: selectedSchedule || 'otomatis',
        jadwalRingkasan: 'Absensi Guru/Pengurus',
        status: 'BERHASIL',
        pesan: `Kehadiran tercatat pada ${now}.`,
        operator: operatorName,
        operatorId,
      });

      return NextResponse.json({
        success: true,
        status: 'BERHASIL',
        message: `✅ ${guru.nama} (Guru/Pengurus)\nKehadiran berhasil dicatat pada ${now}!`,
        nama: guru.nama,
      });
    }

    await recordScanAbsenLog(db, {
      tanggal: today,
      waktuScan: now,
      tipeSubjek: 'tidak_dikenal',
      kodeScan: rawCode,
      nama: 'Kartu Tidak Dikenal',
      metode: scanMethod,
      targetKategori: selectedSchedule || 'otomatis',
      jadwalRingkasan: rawCode.length > 24 ? `${rawCode.slice(0, 24)}...` : rawCode,
      status: 'TIDAK_DITEMUKAN',
      pesan: 'Kartu tidak terdaftar di sistem.',
      operator: operatorName,
      operatorId,
    });

    return NextResponse.json({
      success: false,
      status: 'TIDAK_DITEMUKAN',
      message: `Kartu tidak terdaftar di sistem (Data Scan: ${rawCode}). Silakan lakukan pairing terlebih dahulu.`,
    }, { status: 404 });

  } catch (error: any) {
    console.error('API scan-absen Error:', error);
    return NextResponse.json({ success: false, message: 'Terjadi kesalahan server: ' + error.message }, { status: 500 });
  }
}
