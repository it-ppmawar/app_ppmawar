import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';

export interface ActivePendingReminder {
  jadwal_id: number;
  tipe: 'madin' | 'quran' | 'kamar' | 'hijriyah';
  mata_pelajaran: string;
  kelas_nama: string;
  jam_mulai: string;
  jam_selesai: string;
  guru_id: number;
  guru_nama: string;
  guru_whatsapp: string;
  hari: string;
  hijri_label?: string;
  quick_url?: string;
  quick_izin_url?: string;
  quick_token?: string;
}

import { createShortTokensBatch } from '@/lib/auth/shortToken';
import { resolveEffectiveSchedules } from '@/lib/jadwal/resolveEffectiveSchedules';

export async function getActivePendingReminders(): Promise<ActivePendingReminder[]> {
  try {
    const localISOTime = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }); // YYYY-MM-DD
    const currentTime = new Date().toLocaleTimeString('sv-SE', { timeZone: 'Asia/Jakarta', hour12: false }); // HH:mm:ss

    const parseTime = (timeStr: string) => {
      const [h, m, s] = timeStr.split(':').map(Number);
      return (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
    };

    const currentSecs = parseTime(currentTime);

    // 1. Gunakan resolver terpusat (menghormati Mode Ramadhan: madin libur, quran jam override, dan jadwal Hijriyah)
    const eff = await resolveEffectiveSchedules({ dateStr: localISOTime, timeStr: currentTime });
    const madinRows = eff.madin.filter((s) => s.guru_id);
    const quranRows = eff.quran.filter((s) => s.guru_id);
    const kegiatanRows = eff.kegiatan.filter((s) => s.guru_id);
    const hijriRows = eff.hijriyah.filter((s) => s.guru_id && s.kirim_pengingat !== 0);

    const allActiveSchedules: ActivePendingReminder[] = [];

    // Fetch pengaturan waktu tenggang & waktu mulai
    let waktuTenggang = 3;
    let waktuMulai = 30;
    try {
      const [stgRows] = await pool.execute<RowDataPacket[]>(
        'SELECT nama_pengaturan, nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan IN ("waktu_tenggang_absensi", "waktu_mulai_absensi")'
      );
      stgRows.forEach((row: any) => {
        if (row.nama_pengaturan === 'waktu_tenggang_absensi') {
          const p = parseInt(row.nilai);
          if (!isNaN(p) && p > 0) waktuTenggang = p;
        } else if (row.nama_pengaturan === 'waktu_mulai_absensi') {
          const p = parseInt(row.nilai);
          if (!isNaN(p) && p >= 0) waktuMulai = p;
        }
      });
    } catch (_) {}

    const processRows = (rows: any[], tipe: 'madin' | 'quran' | 'kamar' | 'hijriyah') => {
      for (const row of rows) {
        const mulaiSecs = parseTime(row.jam_mulai);
        const selesaiSecs = parseTime(row.jam_selesai);

        // Window: waktuMulai menit sebelum mulai sampai waktuTenggang jam setelah selesai
        const windowStart = mulaiSecs - waktuMulai * 60;
        const windowEnd = selesaiSecs + waktuTenggang * 3600;

        if (currentSecs >= windowStart && currentSecs <= windowEnd) {
          allActiveSchedules.push({
            jadwal_id: row.jadwal_id,
            tipe,
            mata_pelajaran: row.mata_pelajaran || '',
            kelas_nama: row.kelas_nama || row.nama_kelas || '',
            jam_mulai: row.jam_mulai,
            jam_selesai: row.jam_selesai,
            guru_id: row.guru_id,
            guru_nama: row.guru_nama || 'Tanpa Nama',
            guru_whatsapp: row.guru_whatsapp || '',
            hari: row.hari,
            hijri_label: row.hijri_slot?.formattedMalamLatin || undefined,
            quick_token: '',
            quick_url: '',
            quick_izin_url: ''
          });
        }
      }
    };

    processRows(madinRows, 'madin');
    processRows(quranRows, 'quran');
    processRows(kegiatanRows, 'kamar');
    processRows(hijriRows, 'hijriyah');

    if (allActiveSchedules.length === 0) {
      return [];
    }

    // 2. Batch check attendance for these active schedules
    const madinIds = allActiveSchedules.filter(s => s.tipe === 'madin').map(s => s.jadwal_id);
    const quranIds = allActiveSchedules.filter(s => s.tipe === 'quran').map(s => s.jadwal_id);
    const kamarIds = allActiveSchedules.filter(s => s.tipe === 'kamar').map(s => s.jadwal_id);
    const hijriIds = allActiveSchedules.filter(s => s.tipe === 'hijriyah').map(s => s.jadwal_id);

    const attendedMadin = new Set<number>();
    const attendedQuran = new Set<number>();
    const attendedKamar = new Set<number>();
    const attendedHijri = new Set<number>();

    if (madinIds.length > 0) {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT DISTINCT jadwal_madin_id FROM absensi WHERE tanggal = ? AND jadwal_madin_id IN (${madinIds.join(',')})`,
        [localISOTime]
      );
      rows.forEach(r => attendedMadin.add(r.jadwal_madin_id));
    }

    if (quranIds.length > 0) {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT DISTINCT jadwal_quran_id FROM absensi_quran WHERE tanggal = ? AND jadwal_quran_id IN (${quranIds.join(',')})`,
        [localISOTime]
      );
      rows.forEach(r => attendedQuran.add(r.jadwal_quran_id));
    }

    if (kamarIds.length > 0) {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT DISTINCT kegiatan_id FROM absensi_kegiatan WHERE tanggal = ? AND kegiatan_id IN (${kamarIds.join(',')})`,
        [localISOTime]
      );
      rows.forEach(r => attendedKamar.add(r.kegiatan_id));
    }

    if (hijriIds.length > 0) {
      try {
        const [rows] = await pool.query<RowDataPacket[]>(
          `SELECT DISTINCT jadwal_hijriyah_id FROM absensi_hijriyah WHERE tanggal = ? AND jadwal_hijriyah_id IN (${hijriIds.join(',')})`,
          [localISOTime]
        );
        rows.forEach(r => attendedHijri.add(r.jadwal_hijriyah_id));
      } catch (_) {}
    }

    // 3. Keep only those schedules that do NOT have attendance recorded
    const pendingReminders = allActiveSchedules.filter(s => {
      if (s.tipe === 'madin') return !attendedMadin.has(s.jadwal_id);
      if (s.tipe === 'quran') return !attendedQuran.has(s.jadwal_id);
      if (s.tipe === 'kamar') return !attendedKamar.has(s.jadwal_id);
      if (s.tipe === 'hijriyah') return !attendedHijri.has(s.jadwal_id);
      return true;
    });

    // 4. Merge combined schedules for the same teacher at the same time
    const mergedMap = new Map<string, ActivePendingReminder>();
    for (const item of pendingReminders) {
      const key = `${item.guru_id}_${item.tipe}_${item.hari}_${item.jam_mulai}_${item.jam_selesai}`;
      if (mergedMap.has(key)) {
        const existing = mergedMap.get(key)!;
        if (!existing.kelas_nama.includes(item.kelas_nama)) {
          existing.kelas_nama = `${existing.kelas_nama} & ${item.kelas_nama}`;
        }
        if (item.mata_pelajaran && !existing.mata_pelajaran.includes(item.mata_pelajaran)) {
          existing.mata_pelajaran = `${existing.mata_pelajaran} & ${item.mata_pelajaran}`;
        }
      } else {
        mergedMap.set(key, { ...item });
      }
    }

    // 5. Buat short token (8 karakter ringkas) secara batch untuk semua pengingat yang perlu dikirimi tautan absensi
    const mergedList = Array.from(mergedMap.values());
    try {
      const tokenItems = mergedList.map(item => {
        // Sinkronkan masa berlaku token secara fleksibel dengan Waktu Tenggang dari Pengaturan Database
        // Token aktif hingga batas toleransi berakhir (jam_selesai + waktuTenggang jam)
        const selesaiSecs = item.jam_selesai ? parseTime(item.jam_selesai) : currentSecs;
        const windowEndSecs = selesaiSecs + waktuTenggang * 3600;
        let remainingSecs = windowEndSecs - currentSecs;

        // Minimal masa berlaku adalah waktuTenggang jam penuh dari saat pesan dibuat
        if (remainingSecs < waktuTenggang * 3600) {
          remainingSecs = waktuTenggang * 3600;
        }

        // ref_key: kunci idempoten agar token tidak berubah selama window aktif
        // Format: quick_{guru_id}_{jadwal_id}_{tipe}_{date}
        const refKey = `quick_${item.guru_id}_${item.jadwal_id}_${item.tipe}_${localISOTime}`;

        return {
          payload: {
            type: 'quick_absen',
            guru_id: item.guru_id,
            guru_nama: item.guru_nama,
            jadwal_id: item.jadwal_id,
            tipe: item.tipe,
            date: localISOTime,
            waktu_tenggang: waktuTenggang
          },
          expiresIn: `${Math.ceil(remainingSecs / 3600)}h`,
          type: 'quick_absen',
          refKey
        };
      });

      const shortTokens = await createShortTokensBatch(tokenItems);
      shortTokens.forEach((tok, idx) => {
        const url = `https://app.ppmawar.or.id/absen/quick?token=${tok}`;
        mergedList[idx].quick_token = tok;
        mergedList[idx].quick_url = url;
        mergedList[idx].quick_izin_url = `${url}&action=izin`;
      });
    } catch (tokenErr) {
      console.warn('Gagal generate short token untuk pengingat aktif, URL dikosongkan:', tokenErr);
    }

    return mergedList;
  } catch (error) {
    console.error('Error calculating active pending reminders:', error);
    return [];
  }
}
