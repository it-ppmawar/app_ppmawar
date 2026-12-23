import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { createShortToken } from '@/lib/auth/shortToken';
import { isModeLiburActive } from '@/lib/settings/modeLibur';

export const dynamic = 'force-dynamic';

// Endpoint ini dipanggil oleh cPanel Cron Job setiap 15 menit:
// curl "https://app.ppmawar.or.id/api/push/send-reminders?secret=GANTI_DENGAN_SECRET_ANDA"

const CRON_SECRET = process.env.CRON_SECRET || 'ppmawar-cron-2026';
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_EMAIL = process.env.VAPID_EMAIL || 'mailto:admin@ppmawar.or.id';
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://app.ppmawar.or.id';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const secret = searchParams.get('secret');

    // Proteksi agar hanya cron job yang bisa memanggil
    if (secret !== CRON_SECRET) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      return NextResponse.json({ error: 'VAPID keys belum dikonfigurasi di .env' }, { status: 500 });
    }

    if (await isModeLiburActive()) {
      return NextResponse.json({
        success: true,
        sent: 0,
        mode_libur: true,
        message: 'Mode Libur Pesantren sedang aktif. Pengiriman notifikasi pengingat dijeda sementara.',
      });
    }

    // Waktu sekarang di WIB
    const nowWIB = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
    const formatterDay = new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' });
    let hariIni = formatterDay.format(new Date());
    if (hariIni === 'Minggu') hariIni = 'Ahad';

    const hh = nowWIB.getHours();
    const mm = nowWIB.getMinutes();
    const currentSecs = hh * 3600 + mm * 60;

    // Window: cari jadwal yang mulai 25-35 menit dari sekarang
    const windowStart = currentSecs + 25 * 60;
    const windowEnd = currentSecs + 35 * 60;

    const toSecs = (t: string) => {
      const [h, m] = t.split(':').map(Number);
      return h * 3600 + m * 60;
    };

    // Ambil semua jadwal efektif hari ini (menghormati Mode Ramadhan: madin libur, quran jam override, dan jadwal Hijriyah)
    const todayDateStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
    const nowTimeStr = new Date().toLocaleTimeString('sv-SE', { timeZone: 'Asia/Jakarta', hour12: false });

    let allJadwal: any[] = [];
    try {
      const { resolveEffectiveSchedules } = await import('@/lib/jadwal/resolveEffectiveSchedules');
      const eff = await resolveEffectiveSchedules({ dateStr: todayDateStr, timeStr: nowTimeStr });
      allJadwal = [
        ...eff.madin.filter(s => s.guru_id).map(s => ({ ...s, id: s.jadwal_id })),
        ...eff.quran.filter(s => s.guru_id).map(s => ({ ...s, id: s.jadwal_id })),
        ...eff.kegiatan.filter(s => s.guru_id).map(s => ({ ...s, id: s.jadwal_id })),
        ...eff.hijriyah.filter(s => s.guru_id && s.kirim_pengingat !== 0).map(s => ({
          ...s,
          id: s.jadwal_id,
          kelas_nama: s.target_label,
        })),
      ];
    } catch {
      const [madinRows] = await pool.query<RowDataPacket[]>(`
        SELECT j.jadwal_id as id, j.jam_mulai, j.jam_selesai, j.mata_pelajaran,
               m.nama_kelas as kelas_nama, 'madin' as tipe,
               g.guru_id, g.nama as guru_nama, g.user_id
        FROM jadwal_madin j
        JOIN kelas_madin m ON j.kelas_madin_id = m.kelas_id
        JOIN guru g ON j.guru_id = g.guru_id
        WHERE j.hari = ?
      `, [hariIni]);

      const [quranRows] = await pool.query<RowDataPacket[]>(`
        SELECT j.id, j.jam_mulai, j.jam_selesai, j.mata_pelajaran,
               q.nama_kelas as kelas_nama, 'quran' as tipe,
               g.guru_id, g.nama as guru_nama, g.user_id
        FROM jadwal_quran j
        JOIN kelas_quran q ON j.kelas_quran_id = q.id
        JOIN guru g ON j.guru_id = g.guru_id
        WHERE j.hari = ?
      `, [hariIni]);

      const [kegiatanRows] = await pool.query<RowDataPacket[]>(`
        SELECT jk.kegiatan_id as id, jk.jam_mulai, jk.jam_selesai, jk.nama_kegiatan as mata_pelajaran,
               k.nama_kamar as kelas_nama, 'kegiatan' as tipe,
               g.guru_id, g.nama as guru_nama, g.user_id
        FROM jadwal_kegiatan jk
        JOIN kamar k ON jk.kamar_id = k.kamar_id
        JOIN guru g ON jk.guru_id = g.guru_id
        WHERE jk.hari = ?
      `, [hariIni]);

      allJadwal = [...madinRows, ...quranRows, ...kegiatanRows];
    }

    // Filter yang masuk dalam window 25-35 menit
    const upcoming = allJadwal.filter(j => {
      const s = toSecs(j.jam_mulai);
      return s >= windowStart && s <= windowEnd;
    });

    if (upcoming.length === 0) {
      return NextResponse.json({ success: true, sent: 0, message: 'Tidak ada jadwal dalam 30 menit ke depan.' });
    }

    // Ambil pengaturan waktu tenggang (jam)
    let waktuTenggang = 3;
    try {
      const [settingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT nilai FROM pengaturan_absensi_otomatis WHERE nama_pengaturan = "waktu_tenggang_absensi" LIMIT 1'
      );
      if (settingRows.length > 0 && settingRows[0].nilai) {
        const parsed = parseInt(settingRows[0].nilai);
        if (!isNaN(parsed) && parsed > 0) waktuTenggang = parsed;
      }
    } catch (_) {}

    // Import web-push
    const webpush = require('web-push');
    webpush.setVapidDetails(VAPID_EMAIL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

    let sentCount = 0;
    const errors: string[] = [];

    for (const jadwal of upcoming) {
      // Generate quick token untuk guru ini
      let quickUrl = `${APP_URL}/dashboard/absen`;
      try {
        const todayDate = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
        const quickPayload: any = {
          type: 'quick_absen',
          guru_id: jadwal.guru_id,
          guru_nama: jadwal.guru_nama,
          user_id: jadwal.user_id || null,
          jadwal_id: Number(jadwal.id),
          tipe: jadwal.tipe,
          date: todayDate,
          role: 'guru',
          waktu_tenggang: waktuTenggang,
          createdAt: Date.now()
        };
        const quickToken = await createShortToken(quickPayload, `${waktuTenggang}h`, 'quick_absen');
        quickUrl = `${APP_URL}/absen/quick?token=${quickToken}`;
      } catch (tokenErr: any) {
        errors.push(`quick-token guru_id=${jadwal.guru_id}: ${tokenErr.message}`);
      }

      // Ambil subscription guru terkait
      const [subscriptions] = await pool.query<RowDataPacket[]>(
        `SELECT endpoint, p256dh, auth_key FROM push_subscriptions
         WHERE user_id = (SELECT user_id FROM users WHERE guru_id = ? LIMIT 1)`,
        [jadwal.guru_id]
      );

      const jamMulai = jadwal.jam_mulai.substring(0, 5);
      const jamSelesai = jadwal.jam_selesai.substring(0, 5);
      const jadwalTag = `jadwal_aktif_${jadwal.id}_${new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })}`;

      const payload = JSON.stringify({
        title: `⏰ Pengingat Mengajar – ${jadwal.kelas_nama}`,
        body: `${jadwal.mata_pelajaran} | ${jamMulai} - ${jamSelesai} WIB | Mulai ~30 menit lagi`,
        vibrate: [300, 100, 300, 100, 300],
        tag: jadwalTag,
        renotify: false,
        requireInteraction: true,
        actions: [
          { action: 'open_absen', title: '📋 Input Absen Sekarang' }
        ],
        data: {
          url: quickUrl,
          quickUrl: quickUrl,
          type: 'jadwal_aktif',
          jadwalId: jadwal.id,
          tag: jadwalTag,
        },
      });

      for (const sub of subscriptions) {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_key } },
            payload
          );
          sentCount++;
        } catch (e: any) {
          errors.push(`guru_id=${jadwal.guru_id}: ${e.message}`);
          // Jika subscription expired/invalid, hapus dari DB
          if (e.statusCode === 410 || e.statusCode === 404) {
            await pool.execute(
              'DELETE FROM push_subscriptions WHERE endpoint = ?',
              [sub.endpoint]
            );
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      sent: sentCount,
      upcoming: upcoming.length,
      errors: errors.length > 0 ? errors : undefined,
      message: `✅ ${sentCount} push notifikasi terkirim untuk ${upcoming.length} jadwal mendatang.`,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
