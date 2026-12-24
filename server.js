const express = require('express');
const next = require('next');
const cron = require('node-cron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execSync } = require('child_process');

// Secret internal in-process untuk endpoint cron bell madrasah
if (!process.env.BELL_INTERNAL_SECRET) {
  process.env.BELL_INTERNAL_SECRET = crypto.randomBytes(24).toString('hex');
}


// Load environment variables manually for the custom server
try {
  const { loadEnvConfig } = require('@next/env');
  loadEnvConfig(__dirname);
} catch (e) {
  console.warn('[ENV] loadEnvConfig warning:', e.message);
}

const dev = process.env.NODE_ENV !== 'production';
const app = next({ dev, dir: __dirname });
const handle = app.getRequestHandler();

const port = process.env.PORT || 3000;

app.prepare().then(() => {
  const server = express();

  // Middleware (Hanya gunakan jika membuat API custom murni Express)
  // Jangan gunakan express.json() secara global karena akan merusak Next.js API Routes (App Router)

  // --- BELL / PANGGILAN RUTIN MADRASAH (setiap 1 menit WIB) ---
  let bellTickRunning = false;
  cron.schedule('* * * * *', async () => {
    if (bellTickRunning) return;
    bellTickRunning = true;
    try {
      const fetchUrl = `http://127.0.0.1:${port}/api/panggilan/rutin/tick`;
      const res = await fetch(fetchUrl, {
        method: 'POST',
        headers: {
          'x-bell-secret': process.env.BELL_INTERNAL_SECRET || process.env.CRON_SECRET || '',
        },
      });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (json && json.due_count > 0) {
          console.log(`[CRON BELL] ${json.jam} WIB — ${json.due_count} jadwal dipicu.`);
        }
      }
    } catch (err) {
      console.error('[CRON BELL] Error:', err.message);
    } finally {
      bellTickRunning = false;
    }
  }, { timezone: 'Asia/Jakarta' });

  // --- AUTO-ALPHA GURU & SANTRI (pukul 23:00 WIB) ---
  // Jalankan setiap malam pukul 23:00 untuk mencatat Alpha otomatis bagi jadwal yang sudah lewat
  cron.schedule('0 23 * * *', async () => {
    console.log('[CRON] Memulai Auto-Alpha Guru & Santri otomatis (23:00 WIB)...');

    const mysql = require('mysql2/promise');
    let conn;
    try {
      conn = await mysql.createConnection({
        host: process.env.DB_HOST || '127.0.0.1',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'ppmawaro_app_ppma',
        connectTimeout: 10000
      });

      // Ambil semua pengaturan auto-alpha sekaligus
      const [settingRows] = await conn.execute(
        `SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis 
         WHERE nama_pengaturan IN ('waktu_tenggang_absensi', 'absensi_otomatis_guru',
         'absensi_otomatis_madin', 'absensi_otomatis_quran', 'absensi_otomatis_kegiatan',
         'absensi_otomatis_santri', 'absensi_otomatis_santri_madin', 'absensi_otomatis_santri_quran', 'absensi_otomatis_santri_kegiatan', 'mode_libur')`
      );
      const settingsMap = {};
      settingRows.forEach(r => { settingsMap[r.nama_pengaturan] = r.nilai; });

      // Jika Mode Libur aktif, jeda auto-alpha
      if (settingsMap['mode_libur'] === '1' || settingsMap['mode_libur'] === 'true') {
        return;
      }

      const waktuTenggangJam = settingsMap['waktu_tenggang_absensi'] && !isNaN(parseFloat(settingsMap['waktu_tenggang_absensi']))
        ? parseFloat(settingsMap['waktu_tenggang_absensi']) : 2;
      const tenggangSecs = waktuTenggangJam * 3600;

      const isGuruMaster   = !settingsMap['absensi_otomatis_guru']     || settingsMap['absensi_otomatis_guru']     === '1';
      const isMadin        = isGuruMaster && (!settingsMap['absensi_otomatis_madin']    || settingsMap['absensi_otomatis_madin']    === '1');
      const isQuran        = isGuruMaster && (!settingsMap['absensi_otomatis_quran']    || settingsMap['absensi_otomatis_quran']    === '1');
      const isKegiatan     = isGuruMaster && (!settingsMap['absensi_otomatis_kegiatan'] || settingsMap['absensi_otomatis_kegiatan'] === '1');

      // Toggles auto-alpha santri (default: nonaktif jika belum diset atau bernilai 0)
      const isSantriMaster   = settingsMap['absensi_otomatis_santri'] === '1' || settingsMap['absensi_otomatis_santri'] === 'true';
      const isSantriMadin    = isSantriMaster && (settingsMap['absensi_otomatis_santri_madin'] === '1' || settingsMap['absensi_otomatis_santri_madin'] === 'true');
      const isSantriQuran    = isSantriMaster && (settingsMap['absensi_otomatis_santri_quran'] === '1' || settingsMap['absensi_otomatis_santri_quran'] === 'true');
      const isSantriKegiatan = isSantriMaster && (settingsMap['absensi_otomatis_santri_kegiatan'] === '1' || settingsMap['absensi_otomatis_santri_kegiatan'] === 'true');

      const nowObj   = new Date();
      const todayStr = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(nowObj);
      const nowTime  = nowObj.toLocaleTimeString('sv-SE', { timeZone: 'Asia/Jakarta', hour12: false });
      const rawDay   = new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' }).format(nowObj);
      const hariDB   = rawDay === 'Minggu' ? 'Ahad' : rawDay;

      const parseTimeToSec = (tStr) => {
        const [h, m, s] = String(tStr).split(':').map(Number);
        return (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
      };
      const nowSecs = parseTimeToSec(nowTime);

      let waktuAbsensiVal = nowTime;
      try {
        const [wCols] = await conn.execute("SHOW COLUMNS FROM absensi_guru LIKE 'waktu_absensi'");
        if (wCols && wCols.length > 0) {
          const colType = String(wCols[0].Type || '').toLowerCase();
          if (colType.includes('datetime') || colType.includes('timestamp')) {
            waktuAbsensiVal = `${todayStr} ${nowTime}`;
          }
        }
      } catch (_) {}

      let hasUniqueDay = false;
      try {
        const [uRows] = await conn.execute(
          `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.STATISTICS
           WHERE TABLE_SCHEMA = DATABASE()
             AND TABLE_NAME = 'absensi_guru'
             AND INDEX_NAME = 'unique_guru_tanggal'
             AND NON_UNIQUE = 0`
        );
        hasUniqueDay = Number((uRows && uRows[0] && uRows[0].cnt) || 0) > 0;
      } catch (_) {}

      const syncGuruAttendanceCron = async (schedCol, hadirKet, allowAutoAlpha, guruId, jadwalId, isClassTaught) => {
        const selectSql = hasUniqueDay
          ? `SELECT absensi_id, status FROM absensi_guru WHERE guru_id = ? AND tanggal = ? LIMIT 1`
          : `SELECT absensi_id, status FROM absensi_guru WHERE guru_id = ? AND tanggal = ? AND (${schedCol} = ? OR status IN ('Hadir', 'Izin', 'Sakit')) LIMIT 1`;
        const selectParams = hasUniqueDay ? [guruId, todayStr] : [guruId, todayStr, jadwalId];
        const [guruAtt] = await conn.execute(selectSql, selectParams);

        if (guruAtt.length > 0) {
          const row = guruAtt[0];
          const statusLower = String(row.status || '').trim().toLowerCase();
          if (isClassTaught && statusLower === 'alpha') {
            await conn.execute(
              `UPDATE absensi_guru SET status = 'Hadir', keterangan = ?, is_otomatis = 0, waktu_absensi = ?, ${schedCol} = ? WHERE absensi_id = ?`,
              [hadirKet, waktuAbsensiVal, jadwalId, row.absensi_id]
            );
          }
          return 0;
        }

        if (isClassTaught) {
          await conn.execute(
            `INSERT IGNORE INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, ${schedCol}) VALUES (?, ?, 'Hadir', ?, 0, ?, ?)`,
            [guruId, todayStr, hadirKet, waktuAbsensiVal, jadwalId]
          );
          return 0;
        }

        if (allowAutoAlpha) {
          const [res] = await conn.execute(
            `INSERT IGNORE INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, ${schedCol}) VALUES (?, ?, 'Alpha', 'Otomatis - Tidak Hadir / Mengabsen', 1, ?, ?)`,
            [guruId, todayStr, waktuAbsensiVal, jadwalId]
          );
          return Number((res && res.affectedRows) || 0);
        }

        return 0;
      };

      let totalSantri = 0, totalGuru = 0;

      // Resolusi periode khusus (Mode Ramadhan: madin libur, quran/kegiatan override jam) + kalender Hijriyah
      const hijriCore = require('./src/lib/hijriCore.js');
      let hijriCfg = { lat: '', lng: '', autoMaghrib: true, ihtiyathMinutes: 2, fallbackMaghrib: '18:00', offsetHari: 0, anchors: [] };
      try {
        const [hStg] = await conn.execute(
          `SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis
           WHERE nama_pengaturan IN ('lat_pesantren','lng_pesantren','hijri_auto_maghrib','hijri_ihtiyath_maghrib_menit','hijri_maghrib_fallback','hijri_offset_hari')`
        );
        const hMap = {};
        hStg.forEach(r => { hMap[r.nama_pengaturan] = r.nilai || ''; });
        hijriCfg.lat = hMap.lat_pesantren || '';
        hijriCfg.lng = hMap.lng_pesantren || '';
        hijriCfg.autoMaghrib = hMap.hijri_auto_maghrib !== '0';
        hijriCfg.ihtiyathMinutes = !isNaN(parseInt(hMap.hijri_ihtiyath_maghrib_menit, 10)) ? parseInt(hMap.hijri_ihtiyath_maghrib_menit, 10) : 2;
        hijriCfg.fallbackMaghrib = hMap.hijri_maghrib_fallback || '18:00';
        hijriCfg.offsetHari = !isNaN(parseInt(hMap.hijri_offset_hari, 10)) ? parseInt(hMap.hijri_offset_hari, 10) : 0;
        const [aRows] = await conn.execute(
          "SELECT tahun_hijriyah, bulan_hijriyah, DATE_FORMAT(tanggal_masehi_mulai,'%Y-%m-%d') AS tanggal_masehi_mulai, sumber FROM kalender_hijriyah_awal_bulan"
        );
        hijriCfg.anchors = aRows || [];
      } catch (_) {}

      const matchPeriodeCron = (p, hDate) => {
        if (p.mode_batas === 'manual') return true;
        if (p.mode_batas === 'masehi') {
          if (p.tgl_m_mulai && todayStr < p.tgl_m_mulai) return false;
          if (p.tgl_m_selesai && todayStr > p.tgl_m_selesai) return false;
          return true;
        }
        if (p.tahun_hijriyah && Number(p.tahun_hijriyah) !== hDate.tahunH) return false;
        if (p.bulan_hijriyah && Number(p.bulan_hijriyah) !== hDate.bulanH) return false;
        const minT = p.tgl_h_mulai ? Number(p.tgl_h_mulai) : 1;
        const maxT = p.tgl_h_selesai ? Number(p.tgl_h_selesai) : 30;
        return hDate.tanggalH >= minT && hDate.tanggalH <= maxT;
      };

      let activePeriodesCron = [];
      let overrideMapCron = new Map();
      try {
        const [pRows] = await conn.execute(
          "SELECT id, mode_batas, tahun_hijriyah, bulan_hijriyah, tgl_h_mulai, tgl_h_selesai, DATE_FORMAT(tgl_m_mulai,'%Y-%m-%d') AS tgl_m_mulai, DATE_FORMAT(tgl_m_selesai,'%Y-%m-%d') AS tgl_m_selesai, madin_mode, quran_mode, kegiatan_mode, hijriyah_aktif FROM jadwal_periode_khusus WHERE aktif = 1 ORDER BY id DESC"
        );
        activePeriodesCron = pRows || [];
        if (activePeriodesCron.length > 0) {
          const pIds = activePeriodesCron.map(p => Number(p.id)).filter(Boolean);
          const [ovRows] = await conn.query(
            `SELECT periode_id, tipe, jadwal_id, is_libur, jam_selesai_override FROM jadwal_reguler_override WHERE periode_id IN (${pIds.map(() => '?').join(',')})`,
            pIds
          );
          (ovRows || []).forEach(ov => { overrideMapCron.set(`${ov.periode_id}_${ov.tipe}_${ov.jadwal_id}`, ov); });
        }
      } catch (_) {}

      const evalSlotOverrideCron = (tipe, jadwalId, jamMulai, jamSelesai) => {
        const hSlot = hijriCore.resolveHijriDate({ dateStr: todayStr, timeStr: String(jamMulai || '10:00'), ...hijriCfg });
        const matched = activePeriodesCron.find(p => matchPeriodeCron(p, hSlot));
        if (!matched) return { skip: false, jamSelesai };
        const mode = tipe === 'madin' ? matched.madin_mode : tipe === 'quran' ? matched.quran_mode : matched.kegiatan_mode;
        if (mode === 'libur') return { skip: true, jamSelesai };
        const ov = overrideMapCron.get(`${matched.id}_${tipe}_${jadwalId}`);
        if (ov) {
          if (Number(ov.is_libur) === 1) return { skip: true, jamSelesai };
          if (ov.jam_selesai_override) return { skip: false, jamSelesai: String(ov.jam_selesai_override) };
        }
        return { skip: false, jamSelesai };
      };

      await conn.beginTransaction();

      // ===== 1. JADWAL MADIN =====
      const [madinJadwal] = await conn.execute(
        `SELECT j.jadwal_id, j.jam_mulai, j.jam_selesai, j.mata_pelajaran, j.kelas_madin_id, km.nama_kelas, j.guru_id
         FROM jadwal_madin j JOIN kelas_madin km ON j.kelas_madin_id = km.kelas_id
         WHERE j.hari = ?`, [hariDB]
      );
      for (const jadwal of madinJadwal) {
        const ovM = evalSlotOverrideCron('madin', jadwal.jadwal_id, jadwal.jam_mulai, jadwal.jam_selesai);
        if (ovM.skip) continue;
        if (nowSecs <= parseTimeToSec(ovM.jamSelesai) + tenggangSecs) continue;

        const [existing] = await conn.execute(
          'SELECT COUNT(*) as cnt FROM absensi WHERE jadwal_madin_id = ? AND tanggal = ?',
          [jadwal.jadwal_id, todayStr]
        );
        const isClassTaught = ((existing[0] && existing[0].cnt) || 0) > 0;

        if (jadwal.guru_id) {
          totalGuru += await syncGuruAttendanceCron(
            'jadwal_madin_id',
            'Mengajar Kelas (Tersinkronisasi)',
            isMadin,
            jadwal.guru_id,
            jadwal.jadwal_id,
            isClassTaught
          );
        }

        if (isClassTaught) continue;

        if (isSantriMadin) {
          const [santri] = await conn.execute(
            'SELECT murid_id FROM murid WHERE kelas_madin_id = ? OR kelas_madin_2_id = ?',
            [jadwal.kelas_madin_id, jadwal.kelas_madin_id]
          );
          for (const s of santri) {
            await conn.execute(
              'INSERT IGNORE INTO absensi (jadwal_madin_id, murid_id, tanggal, status, keterangan) VALUES (?, ?, ?, "Alpha", "Otomatis - Tidak Hadir")',
              [jadwal.jadwal_id, s.murid_id, todayStr]
            );
            totalSantri++;
          }
        }
      }

      // ===== 2. JADWAL QURAN =====
      const [quranJadwal] = await conn.execute(
        `SELECT j.id as jadwal_id, j.jam_mulai, j.jam_selesai, j.mata_pelajaran, j.kelas_quran_id, kq.nama_kelas, j.guru_id
         FROM jadwal_quran j JOIN kelas_quran kq ON j.kelas_quran_id = kq.id
         WHERE j.hari = ?`, [hariDB]
      );
      for (const jadwal of quranJadwal) {
        const ovQ = evalSlotOverrideCron('quran', jadwal.jadwal_id, jadwal.jam_mulai, jadwal.jam_selesai);
        if (ovQ.skip) continue;
        if (nowSecs <= parseTimeToSec(ovQ.jamSelesai) + tenggangSecs) continue;

        const [existing] = await conn.execute(
          'SELECT COUNT(*) as cnt FROM absensi_quran WHERE jadwal_quran_id = ? AND tanggal = ?',
          [jadwal.jadwal_id, todayStr]
        );
        const isClassTaught = ((existing[0] && existing[0].cnt) || 0) > 0;

        if (jadwal.guru_id) {
          totalGuru += await syncGuruAttendanceCron(
            'jadwal_quran_id',
            'Mengajar Al-Quran (Tersinkronisasi)',
            isQuran,
            jadwal.guru_id,
            jadwal.jadwal_id,
            isClassTaught
          );
        }

        if (isClassTaught) continue;

        if (isSantriQuran) {
          const [santri] = await conn.execute(
            'SELECT murid_id FROM murid WHERE kelas_quran_id = ?',
            [jadwal.kelas_quran_id]
          );
          for (const s of santri) {
            await conn.execute(
              'INSERT IGNORE INTO absensi_quran (jadwal_quran_id, murid_id, tanggal, status, keterangan) VALUES (?, ?, ?, "Alpha", "Otomatis - Tidak Hadir")',
              [jadwal.jadwal_id, s.murid_id, todayStr]
            );
            totalSantri++;
          }
        }
      }

      // ===== 3. JADWAL KEGIATAN =====
      const [kegiatanJadwal] = await conn.execute(
        `SELECT j.kegiatan_id as jadwal_id, j.jam_mulai, j.jam_selesai, j.nama_kegiatan, j.kamar_id, k.nama_kamar, j.guru_id
         FROM jadwal_kegiatan j JOIN kamar k ON j.kamar_id = k.kamar_id
         WHERE j.hari = ?`, [hariDB]
      );
      for (const jadwal of kegiatanJadwal) {
        const ovK = evalSlotOverrideCron('kegiatan', jadwal.jadwal_id, jadwal.jam_mulai, jadwal.jam_selesai);
        if (ovK.skip) continue;
        if (nowSecs <= parseTimeToSec(ovK.jamSelesai) + tenggangSecs) continue;

        const [existing] = await conn.execute(
          'SELECT COUNT(*) as cnt FROM absensi_kegiatan WHERE kegiatan_id = ? AND tanggal = ?',
          [jadwal.jadwal_id, todayStr]
        );
        const isClassTaught = ((existing[0] && existing[0].cnt) || 0) > 0;

        if (jadwal.guru_id) {
          totalGuru += await syncGuruAttendanceCron(
            'kegiatan_id',
            'Mendampingi Kegiatan (Tersinkronisasi)',
            isKegiatan,
            jadwal.guru_id,
            jadwal.jadwal_id,
            isClassTaught
          );
        }

        if (isClassTaught) continue;

        if (isSantriKegiatan) {
          const [santri] = await conn.execute(
            'SELECT murid_id FROM murid WHERE kamar_id = ?',
            [jadwal.kamar_id]
          );
          for (const s of santri) {
            await conn.execute(
              'INSERT IGNORE INTO absensi_kegiatan (kegiatan_id, murid_id, tanggal, status, keterangan) VALUES (?, ?, ?, "Alpha", "Otomatis - Tidak Hadir")',
              [jadwal.jadwal_id, s.murid_id, todayStr]
            );
            totalSantri++;
          }
        }
      }

      // ===== 4. JADWAL HIJRIYAH (auto_alpha = 1 saja; evaluasi per slot jam_mulai) =====
      try {
        const [jhRows] = await conn.execute(
          'SELECT * FROM jadwal_hijriyah WHERE aktif = 1 AND auto_alpha = 1'
        );
        for (const h of jhRows || []) {
          const hSlot = hijriCore.resolveHijriDate({ dateStr: todayStr, timeStr: String(h.jam_mulai || '19:00'), ...hijriCfg });
          if (!hijriCore.isJadwalHijriyahMatch(h, hSlot)) continue;
          if (nowSecs <= parseTimeToSec(h.jam_selesai) + tenggangSecs) continue;

          const [exH] = await conn.execute(
            'SELECT COUNT(*) as cnt FROM absensi_hijriyah WHERE jadwal_hijriyah_id = ? AND tanggal = ?',
            [h.id, todayStr]
          );
          const isTaughtH = ((exH[0] && exH[0].cnt) || 0) > 0;
          if (isTaughtH) continue;

          if (h.guru_id && h.wajib_absen_guru) {
            const [resG] = await conn.execute(
              'INSERT IGNORE INTO absensi_guru (guru_id, tanggal, status, keterangan, is_otomatis, waktu_absensi, jadwal_hijriyah_id) VALUES (?, ?, "Alpha", ?, 1, ?, ?)',
              [h.guru_id, todayStr, `Otomatis Hijriyah - ${h.nama_kegiatan}`, waktuAbsensiVal, h.id]
            );
            totalGuru += Number((resG && resG.affectedRows) || 0);
          }

          if (h.wajib_absen_santri && h.target_tipe !== 'guru_only') {
            let whereH = '1=1';
            let paramsH = [];
            if (h.target_tipe === 'asrama' && h.target_id) {
              whereH = 'kamar_id IN (SELECT kamar_id FROM kamar WHERE nama_asrama = ?)';
              paramsH = [h.target_id];
            } else if (h.target_tipe === 'kamar' && h.target_id) {
              whereH = 'kamar_id = ?';
              paramsH = [h.target_id];
            } else if (h.target_tipe === 'kelas_madin' && h.target_id) {
              whereH = '(kelas_madin_id = ? OR kelas_madin_2_id = ?)';
              paramsH = [h.target_id, h.target_id];
            } else if (h.target_tipe === 'kelas_quran' && h.target_id) {
              whereH = 'kelas_quran_id = ?';
              paramsH = [h.target_id];
            }
            const [santriH] = await conn.query(`SELECT murid_id FROM murid WHERE ${whereH}`, paramsH);
            for (const s of santriH || []) {
              await conn.execute(
                'INSERT IGNORE INTO absensi_hijriyah (jadwal_hijriyah_id, murid_id, tanggal, tahun_hijriyah, bulan_hijriyah, tanggal_hijriyah, status, keterangan) VALUES (?, ?, ?, ?, ?, ?, "Alpha", "Otomatis - Tidak Hadir")',
                [h.id, s.murid_id, todayStr, hSlot.tahunH, hSlot.bulanH, hSlot.tanggalH]
              );
              totalSantri++;
            }
          }
        }
      } catch (_) {}

      await conn.commit();
      console.log(`[CRON] Auto-Alpha selesai: ${totalSantri} santri + ${totalGuru} guru ditandai Alpha.`);

    } catch (err) {
      if (conn) await conn.rollback().catch(() => {});
      console.error('[CRON] Auto-Alpha error:', err.message);
    } finally {
      if (conn) await conn.end().catch(() => {});
    }
  }, { timezone: 'Asia/Jakarta' });

  // --- SINKRONISASI OTOMATIS DATA SANTRI ---
  // Jalankan pengecekan setiap hari pada pukul 02:00 pagi
  cron.schedule('0 2 * * *', async () => {
    console.log('[CRON] Memulai pengecekan sinkronisasi otomatis data santri...');
    
    const mysql = require('mysql2/promise');
    let connection;
    try {
      connection = await mysql.createConnection({
        host: process.env.DB_HOST || '127.0.0.1',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'ppmawaro_app_ppma',
        connectTimeout: 10000
      });

      const [rows] = await connection.query(
        "SELECT * FROM pengaturan_absensi_otomatis WHERE nama_pengaturan IN ('rutinitas_sinkronisasi', 'terakhir_sinkronisasi')"
      );

      const settings = {};
      rows.forEach(row => {
        settings[row.nama_pengaturan] = row.nilai;
      });

      const rutinitas = settings.rutinitas_sinkronisasi || 'manual';
      const terakhir = settings.terakhir_sinkronisasi ? new Date(settings.terakhir_sinkronisasi) : null;

      if (rutinitas === 'manual') {
        console.log('[CRON] Rutinitas sinkronisasi diset MANUAL. Melewati...');
        return;
      }

      let isDue = false;
      const now = new Date();

      if (!terakhir) {
        isDue = true;
      } else {
        const diffMs = now - terakhir;
        const diffDays = diffMs / (1000 * 60 * 60 * 24);

        if (rutinitas === 'harian' && diffDays >= 0.9) {
          isDue = true;
        } else if (rutinitas === 'mingguan' && diffDays >= 6.9) {
          isDue = true;
        } else if (rutinitas === 'bulanan' && diffDays >= 29.9) {
          isDue = true;
        }
      }

      if (isDue) {
        console.log(`[CRON] Sinkronisasi otomatis terpicu (jadwal: ${rutinitas}). Menghubungi API lokal...`);
        const fetchUrl = `http://127.0.0.1:${port}/api/sync/murid`;
        const res = await fetch(fetchUrl);
        const json = await res.json();
        if (json.success) {
          console.log(`[CRON] Sinkronisasi otomatis berhasil: total_data_mitra=${json.total_data_mitra}, new=${json.new_students}, updated=${json.updated_students}`);
        } else {
          console.error('[CRON] Sinkronisasi otomatis gagal:', json.message || json.error);
        }
      } else {
        console.log(`[CRON] Belum waktunya sinkronisasi (jadwal: ${rutinitas}, terakhir: ${terakhir ? terakhir.toLocaleString() : 'Never'}).`);
      }
    } catch (err) {
      console.error('[CRON] Error saat menjalankan rutinitas sinkronisasi:', err.message);
    } finally {
      if (connection) {
        await connection.end().catch(() => {});
      }
    }
  });

  // API Route Khusus (Bisa juga ditangani oleh Next.js API Routes)
  server.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      message: 'Express Server & Next.js running normally.',
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryUsageMB: {
        rss: Math.round(process.memoryUsage().rss / 1024 / 1024),
        heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024)
      }
    });
  });

  // Cegah browser & LiteSpeed caching pada dokumen HTML agar pembaruan tampilan langsung aktif
  server.use((req, res, next) => {
    if (!req.url.startsWith('/_next/static') && !req.url.startsWith('/favicon.ico')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  // Tangani semua request lain melalui Next.js App Router
  server.use((req, res) => {
    return handle(req, res);
  });

  server.listen(port, (err) => {
    if (err) throw err;
    console.log(`> Ready on http://localhost:${port}`);
    console.log(`> Mode: ${dev ? 'Development' : 'Production'}`);
    console.log(`> Background Worker (Cron) Aktif`);
  });
}).catch((ex) => {
  console.error(ex.stack);
  process.exit(1);
});
