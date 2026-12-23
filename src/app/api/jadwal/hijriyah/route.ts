import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { ensureHijriDB } from '@/lib/ensureHijriDB';
import {
  buildHijriMonthPreview,
  getResolvedHijriNow,
  isJadwalHijriyahMatch,
  loadHijriSystemConfig,
  resolveHijriDate,
} from '@/lib/hijriCalendar';
import {
  buildHijriTargetLabelMap,
  formatHijriTargetLabel,
} from '@/lib/jadwal/resolveEffectiveSchedules';

export const dynamic = 'force-dynamic';
const NO_CACHE = { 'Cache-Control': 'no-store, max-age=0, must-revalidate' };

async function getAuth() {
  const cookieStore = await cookies();
  const token = cookieStore.get('token')?.value;
  if (!token) return null;
  return verifyToken(token) as any;
}

function normalizeTime(raw: any): string {
  const s = String(raw || '').trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{2}:\d{2}$/.test(s)) return `${s}:00`;
  return '';
}

/**
 * GET /api/jadwal/hijriyah
 * Query opsional:
 * - ?bulan=9 (filter bulan tertentu; kosong = semua bulan)
 * - ?preview=1&tahun=1448&bulan=9 (kembalikan kalender 29/30 hari beserta jadwal cocok per hari)
 */
export async function GET(request: Request) {
  try {
    const payload = await getAuth();
    if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_CACHE });

    await ensureHijriDB();
    const { searchParams } = new URL(request.url);
    const bulanFilter = searchParams.get('bulan');
    const preview = searchParams.get('preview') === '1';

    const config = await loadHijriSystemConfig();
    const { hijri: nowHijri } = await getResolvedHijriNow({ config });
    const targetMaps = await buildHijriTargetLabelMap();

    let sql = `
      SELECT jh.*, g.nama AS guru_nama
      FROM jadwal_hijriyah jh
      LEFT JOIN guru g ON jh.guru_id = g.guru_id
    `;
    const params: any[] = [];
    if (bulanFilter !== null && bulanFilter !== '' && bulanFilter !== 'all') {
      const bNum = parseInt(bulanFilter, 10);
      if (Number.isFinite(bNum)) {
        sql += ' WHERE (jh.bulan_hijriyah = ? OR jh.bulan_hijriyah = 0)';
        params.push(bNum);
      }
    }
    sql += ' ORDER BY jh.bulan_hijriyah ASC, jh.waktu_bagian ASC, jh.jam_mulai ASC';

    const [rows] = await pool.query<RowDataPacket[]>(sql, params);
    const data = rows.map((r) => ({
      ...r,
      jam_mulai: String(r.jam_mulai || '').slice(0, 5),
      jam_selesai: String(r.jam_selesai || '').slice(0, 5),
      target_label: formatHijriTargetLabel(r.target_tipe, r.target_id, targetMaps, r.tempat),
    }));

    let calendarPreview: any[] | undefined = undefined;
    if (preview) {
      const pTahun = parseInt(searchParams.get('tahun') || String(nowHijri.tahunH), 10);
      const pBulan = parseInt(searchParams.get('bulan') || String(nowHijri.bulanH), 10);
      if (pTahun > 1300 && pBulan >= 1 && pBulan <= 12) {
        const days = buildHijriMonthPreview(pTahun, pBulan, config);
        // Ambil semua jadwal aktif yang berlaku pada bulan tersebut
        const [allActive] = await pool.query<RowDataPacket[]>(
          `SELECT jh.*, g.nama AS guru_nama
           FROM jadwal_hijriyah jh
           LEFT JOIN guru g ON jh.guru_id = g.guru_id
           WHERE jh.aktif = 1 AND (jh.bulan_hijriyah = ? OR jh.bulan_hijriyah = 0)
           ORDER BY jh.jam_mulai ASC`,
          [pBulan]
        );

        calendarPreview = days.map((day) => {
          const items: any[] = [];
          for (const j of allActive) {
            const jm = String(j.jam_mulai || '00:00').slice(0, 5);
            // Malam hari ke-t jatuh pada tanggalMasehiMalamMulai setelah Maghrib
            const malamRes = resolveHijriDate({
              dateStr: day.tanggalMasehiMalamMulai,
              timeStr: jm,
              lat: config.lat,
              lng: config.lng,
              autoMaghrib: config.autoMaghrib,
              ihtiyathMinutes: config.ihtiyathMinutes,
              fallbackMaghrib: config.fallbackMaghrib,
              offsetHari: config.offsetHari,
              anchors: config.anchors,
            });
            // Dini hari & siang hari ke-t jatuh pada tanggalMasehiSiang sebelum Maghrib
            const siangRes = resolveHijriDate({
              dateStr: day.tanggalMasehiSiang,
              timeStr: jm,
              lat: config.lat,
              lng: config.lng,
              autoMaghrib: config.autoMaghrib,
              ihtiyathMinutes: config.ihtiyathMinutes,
              fallbackMaghrib: config.fallbackMaghrib,
              offsetHari: config.offsetHari,
              anchors: config.anchors,
            });

            if (malamRes.tahunH === pTahun && malamRes.bulanH === pBulan && malamRes.tanggalH === day.tanggalH && isJadwalHijriyahMatch(j as any, malamRes)) {
              items.push({
                id: j.id,
                nama_kegiatan: j.nama_kegiatan,
                jam_mulai: jm,
                jam_selesai: String(j.jam_selesai || '').slice(0, 5),
                bagian: 'Malam',
                tanggal_masehi: day.tanggalMasehiMalamMulai,
                hari_label: malamRes.hariLabelPesantren,
                guru_nama: j.guru_nama || null,
                target_label: formatHijriTargetLabel(j.target_tipe, j.target_id, targetMaps, j.tempat),
              });
            } else if (siangRes.tahunH === pTahun && siangRes.bulanH === pBulan && siangRes.tanggalH === day.tanggalH && isJadwalHijriyahMatch(j as any, siangRes)) {
              items.push({
                id: j.id,
                nama_kegiatan: j.nama_kegiatan,
                jam_mulai: jm,
                jam_selesai: String(j.jam_selesai || '').slice(0, 5),
                bagian: siangRes.isDiniHari ? 'Dini hari' : 'Siang',
                tanggal_masehi: day.tanggalMasehiSiang,
                hari_label: siangRes.hariIndo,
                guru_nama: j.guru_nama || null,
                target_label: formatHijriTargetLabel(j.target_tipe, j.target_id, targetMaps, j.tempat),
              });
            }
          }
          return { ...day, items };
        });
      }
    }

    // Kembalikan juga opsi master untuk form UI
    const [guruRows] = await pool.execute<RowDataPacket[]>('SELECT guru_id, nama FROM guru ORDER BY nama ASC');

    return NextResponse.json(
      {
        success: true,
        nowHijri,
        data,
        calendarPreview,
        options: {
          guru: guruRows,
          asrama: Array.from(targetMaps.asrama).sort(),
          kamar: Array.from(targetMaps.kamar.entries()).map(([id, nama]) => ({ id, nama })),
          kelas_madin: Array.from(targetMaps.kelasMadin.entries()).map(([id, nama]) => ({ id, nama })),
          kelas_quran: Array.from(targetMaps.kelasQuran.entries()).map(([id, nama]) => ({ id, nama })),
        },
      },
      { headers: NO_CACHE }
    );
  } catch (err: any) {
    console.error('[GET /api/jadwal/hijriyah]', err);
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500, headers: NO_CACHE });
  }
}

export async function POST(request: Request) {
  try {
    const payload = await getAuth();
    if (!payload || (payload.role !== 'admin' && payload.role !== 'staff')) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    await ensureHijriDB();
    const b = await request.json();
    const namaKegiatan = String(b.nama_kegiatan || '').trim();
    const jamMulai = normalizeTime(b.jam_mulai);
    const jamSelesai = normalizeTime(b.jam_selesai);
    const bulan = parseInt(String(b.bulan_hijriyah ?? '9'), 10);

    if (!namaKegiatan || !jamMulai || !jamSelesai || !Number.isFinite(bulan) || bulan < 0 || bulan > 12) {
      return NextResponse.json({ success: false, error: 'Nama kegiatan, bulan Hijriyah (0–12), jam mulai, dan jam selesai wajib diisi' }, { status: 400 });
    }

    const allowedPola = ['semua', 'spesifik', 'rentang', 'ganjil', 'genap'];
    const pola = allowedPola.includes(b.pola_tanggal) ? b.pola_tanggal : 'semua';
    const allowedWaktu = ['malam', 'dini_hari', 'siang', 'bebas'];
    const waktuBagian = allowedWaktu.includes(b.waktu_bagian) ? b.waktu_bagian : 'bebas';
    const allowedTarget = ['semua_santri', 'asrama', 'kamar', 'kelas_madin', 'kelas_quran', 'guru_only'];
    const targetTipe = allowedTarget.includes(b.target_tipe) ? b.target_tipe : 'semua_santri';

    const [res]: any = await pool.execute(
      `INSERT INTO jadwal_hijriyah (
         nama_kegiatan, kategori, bulan_hijriyah, pola_tanggal, daftar_tanggal,
         tgl_mulai, tgl_selesai, filter_hari, waktu_bagian, jam_mulai, jam_selesai,
         lintas_maghrib, target_tipe, target_id, guru_id, tempat,
         wajib_absen_santri, wajib_absen_guru, kirim_pengingat, auto_alpha, aktif, keterangan
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        namaKegiatan,
        String(b.kategori || 'ramadhan').trim(),
        bulan,
        pola,
        b.daftar_tanggal ? String(b.daftar_tanggal).trim() : null,
        b.tgl_mulai ? parseInt(String(b.tgl_mulai), 10) : null,
        b.tgl_selesai ? parseInt(String(b.tgl_selesai), 10) : null,
        b.filter_hari ? String(b.filter_hari).trim() : null,
        waktuBagian,
        jamMulai,
        jamSelesai,
        b.lintas_maghrib ? 1 : 0,
        targetTipe,
        b.target_id ? String(b.target_id).trim() : null,
        b.guru_id ? parseInt(String(b.guru_id), 10) : null,
        b.tempat ? String(b.tempat).trim() : null,
        b.wajib_absen_santri === false || b.wajib_absen_santri === 0 ? 0 : 1,
        b.wajib_absen_guru === false || b.wajib_absen_guru === 0 ? 0 : 1,
        b.kirim_pengingat === false || b.kirim_pengingat === 0 ? 0 : 1,
        b.auto_alpha ? 1 : 0,
        b.aktif === false || b.aktif === 0 ? 0 : 1,
        b.keterangan ? String(b.keterangan).trim() : null,
      ]
    );

    return NextResponse.json({ success: true, id: res.insertId, message: 'Jadwal Hijriyah berhasil ditambahkan' });
  } catch (err: any) {
    console.error('[POST /api/jadwal/hijriyah]', err);
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const payload = await getAuth();
    if (!payload || (payload.role !== 'admin' && payload.role !== 'staff')) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    await ensureHijriDB();
    const b = await request.json();
    const id = parseInt(String(b.id || ''), 10);
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ success: false, error: 'ID jadwal tidak valid' }, { status: 400 });
    }

    // Quick toggle aktif saja
    if (b.toggle_aktif_only === true) {
      await pool.execute('UPDATE jadwal_hijriyah SET aktif = ? WHERE id = ?', [b.aktif ? 1 : 0, id]);
      return NextResponse.json({ success: true, message: 'Status jadwal berhasil diperbarui' });
    }

    const namaKegiatan = String(b.nama_kegiatan || '').trim();
    const jamMulai = normalizeTime(b.jam_mulai);
    const jamSelesai = normalizeTime(b.jam_selesai);
    const bulan = parseInt(String(b.bulan_hijriyah ?? '9'), 10);
    if (!namaKegiatan || !jamMulai || !jamSelesai || !Number.isFinite(bulan) || bulan < 0 || bulan > 12) {
      return NextResponse.json({ success: false, error: 'Data jadwal belum lengkap' }, { status: 400 });
    }

    const allowedPola = ['semua', 'spesifik', 'rentang', 'ganjil', 'genap'];
    const pola = allowedPola.includes(b.pola_tanggal) ? b.pola_tanggal : 'semua';
    const allowedWaktu = ['malam', 'dini_hari', 'siang', 'bebas'];
    const waktuBagian = allowedWaktu.includes(b.waktu_bagian) ? b.waktu_bagian : 'bebas';
    const allowedTarget = ['semua_santri', 'asrama', 'kamar', 'kelas_madin', 'kelas_quran', 'guru_only'];
    const targetTipe = allowedTarget.includes(b.target_tipe) ? b.target_tipe : 'semua_santri';

    await pool.execute(
      `UPDATE jadwal_hijriyah SET
         nama_kegiatan = ?, kategori = ?, bulan_hijriyah = ?, pola_tanggal = ?, daftar_tanggal = ?,
         tgl_mulai = ?, tgl_selesai = ?, filter_hari = ?, waktu_bagian = ?, jam_mulai = ?, jam_selesai = ?,
         lintas_maghrib = ?, target_tipe = ?, target_id = ?, guru_id = ?, tempat = ?,
         wajib_absen_santri = ?, wajib_absen_guru = ?, kirim_pengingat = ?, auto_alpha = ?, aktif = ?, keterangan = ?
       WHERE id = ?`,
      [
        namaKegiatan,
        String(b.kategori || 'ramadhan').trim(),
        bulan,
        pola,
        b.daftar_tanggal ? String(b.daftar_tanggal).trim() : null,
        b.tgl_mulai ? parseInt(String(b.tgl_mulai), 10) : null,
        b.tgl_selesai ? parseInt(String(b.tgl_selesai), 10) : null,
        b.filter_hari ? String(b.filter_hari).trim() : null,
        waktuBagian,
        jamMulai,
        jamSelesai,
        b.lintas_maghrib ? 1 : 0,
        targetTipe,
        b.target_id ? String(b.target_id).trim() : null,
        b.guru_id ? parseInt(String(b.guru_id), 10) : null,
        b.tempat ? String(b.tempat).trim() : null,
        b.wajib_absen_santri === false || b.wajib_absen_santri === 0 ? 0 : 1,
        b.wajib_absen_guru === false || b.wajib_absen_guru === 0 ? 0 : 1,
        b.kirim_pengingat === false || b.kirim_pengingat === 0 ? 0 : 1,
        b.auto_alpha ? 1 : 0,
        b.aktif === false || b.aktif === 0 ? 0 : 1,
        b.keterangan ? String(b.keterangan).trim() : null,
        id,
      ]
    );

    return NextResponse.json({ success: true, message: 'Jadwal Hijriyah berhasil diperbarui' });
  } catch (err: any) {
    console.error('[PUT /api/jadwal/hijriyah]', err);
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const payload = await getAuth();
    if (!payload || (payload.role !== 'admin' && payload.role !== 'staff')) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    await ensureHijriDB();
    const { searchParams } = new URL(request.url);
    const id = parseInt(searchParams.get('id') || '', 10);
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ success: false, error: 'ID tidak valid' }, { status: 400 });
    }

    await pool.execute('DELETE FROM jadwal_hijriyah WHERE id = ?', [id]);
    return NextResponse.json({ success: true, message: 'Jadwal Hijriyah berhasil dihapus' });
  } catch (err: any) {
    console.error('[DELETE /api/jadwal/hijriyah]', err);
    return NextResponse.json({ success: false, error: err.message || 'Server error' }, { status: 500 });
  }
}
