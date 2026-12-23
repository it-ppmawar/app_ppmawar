import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { ensureHijriDB } from '@/lib/ensureHijriDB';
import {
  addDaysToIsoDate,
  buildHijriMonthPreview,
  calculateMaghribTime,
  getResolvedHijriNow,
  loadHijriSystemConfig,
  NAMA_BULAN_HIJRIYAH_ARAB,
  NAMA_BULAN_HIJRIYAH_LATIN,
  resolveHijriDate,
} from '@/lib/hijriCalendar';

export const dynamic = 'force-dynamic';

const NO_CACHE = {
  'Cache-Control': 'no-store, max-age=0, must-revalidate',
};

async function requireAdmin() {
  const cookieStore = await cookies();
  const token = cookieStore.get('token')?.value;
  if (!token) return { ok: false as const, status: 401, error: 'Unauthorized' };
  const payload = verifyToken(token) as any;
  if (!payload || payload.role !== 'admin') {
    return { ok: false as const, status: 403, error: 'Hanya Admin Utama yang dapat mengubah konfigurasi kalender Hijriyah' };
  }
  return { ok: true as const, payload };
}

/**
 * GET /api/hijri/config
 * Query opsional:
 * - ?preview=1&tahun=1448&bulan=9 (preview 29/30 hari bulan Hijriyah)
 * - ?testDate=YYYY-MM-DD&testTime=HH:mm (uji konversi tanggal/jam)
 */
export async function GET(request: Request) {
  try {
    await ensureHijriDB();
    const { searchParams } = new URL(request.url);
    const config = await loadHijriSystemConfig();
    const { hijri: nowHijri } = await getResolvedHijriNow({ config });

    const maghribHariIni = calculateMaghribTime({
      dateStr: nowHijri.tanggalMasehi,
      lat: config.lat,
      lng: config.lng,
      autoMaghrib: config.autoMaghrib,
      ihtiyathMinutes: config.ihtiyathMinutes,
      fallbackTime: config.fallbackMaghrib,
    });

    const preview = searchParams.get('preview') === '1';
    const tahunParam = parseInt(searchParams.get('tahun') || String(nowHijri.tahunH), 10);
    const bulanParam = parseInt(searchParams.get('bulan') || String(nowHijri.bulanH), 10);
    const monthPreview = preview && tahunParam > 1300 && bulanParam >= 1 && bulanParam <= 12
      ? buildHijriMonthPreview(tahunParam, bulanParam, config)
      : undefined;

    const testDate = searchParams.get('testDate');
    const testTime = searchParams.get('testTime');
    const testResult = testDate && /^\d{4}-\d{2}-\d{2}$/.test(testDate)
      ? resolveHijriDate({
          dateStr: testDate,
          timeStr: testTime || '18:00',
          lat: config.lat,
          lng: config.lng,
          autoMaghrib: config.autoMaghrib,
          ihtiyathMinutes: config.ihtiyathMinutes,
          fallbackMaghrib: config.fallbackMaghrib,
          offsetHari: config.offsetHari,
          anchors: config.anchors,
        })
      : undefined;

    // Preview Maghrib 7 hari ke depan
    const maghrib7Hari = Array.from({ length: 7 }, (_, i) => {
      const d = addDaysToIsoDate(nowHijri.tanggalMasehi, i);
      const m = calculateMaghribTime({
        dateStr: d,
        lat: config.lat,
        lng: config.lng,
        autoMaghrib: config.autoMaghrib,
        ihtiyathMinutes: config.ihtiyathMinutes,
        fallbackTime: config.fallbackMaghrib,
      });
      return { tanggal: d, maghrib: m.timeStr, source: m.source };
    });

    return NextResponse.json(
      {
        success: true,
        config,
        nowHijri,
        maghribHariIni,
        maghrib7Hari,
        monthPreview,
        testResult,
        bulanOptions: NAMA_BULAN_HIJRIYAH_LATIN.map((latin, idx) => ({
          bulan: idx + 1,
          latin,
          arab: NAMA_BULAN_HIJRIYAH_ARAB[idx],
        })),
      },
      { headers: NO_CACHE }
    );
  } catch (err: any) {
    console.error('[GET /api/hijri/config]', err);
    return NextResponse.json({ success: false, error: 'Gagal memuat konfigurasi kalender Hijriyah' }, { status: 500, headers: NO_CACHE });
  }
}

/**
 * POST /api/hijri/config
 * Menambah / memperbarui anchor awal bulan Hijriyah resmi (isbat/rukyat/manual).
 */
export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    await ensureHijriDB();
    const body = await request.json();
    const tahun = parseInt(String(body.tahun_hijriyah || ''), 10);
    const bulan = parseInt(String(body.bulan_hijriyah || ''), 10);
    const tanggal = String(body.tanggal_masehi_mulai || '').trim();
    const allowedSumber = ['isbat_kemenag', 'rukyat_pbnu', 'hisab_pesantren', 'manual'];
    const sumber = allowedSumber.includes(body.sumber) ? body.sumber : 'manual';
    const catatan = body.catatan ? String(body.catatan).trim().slice(0, 255) : null;

    if (!Number.isFinite(tahun) || tahun < 1300 || tahun > 1600) {
      return NextResponse.json({ success: false, error: 'Tahun Hijriyah tidak valid (1300–1600)' }, { status: 400 });
    }
    if (!Number.isFinite(bulan) || bulan < 1 || bulan > 12) {
      return NextResponse.json({ success: false, error: 'Bulan Hijriyah harus 1–12' }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
      return NextResponse.json({ success: false, error: 'Format tanggal Masehi harus YYYY-MM-DD' }, { status: 400 });
    }

    await pool.execute(
      `INSERT INTO kalender_hijriyah_awal_bulan
         (tahun_hijriyah, bulan_hijriyah, tanggal_masehi_mulai, sumber, catatan)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         tanggal_masehi_mulai = VALUES(tanggal_masehi_mulai),
         sumber = VALUES(sumber),
         catatan = VALUES(catatan)`,
      [tahun, bulan, tanggal, sumber, catatan]
    );

    const namaBulan = NAMA_BULAN_HIJRIYAH_LATIN[bulan - 1] || `Bulan ${bulan}`;
    return NextResponse.json({
      success: true,
      message: `Anchor 1 ${namaBulan} ${tahun} H (${tanggal}) berhasil disimpan`,
    });
  } catch (err: any) {
    console.error('[POST /api/hijri/config]', err);
    return NextResponse.json({ success: false, error: err.message || 'Gagal menyimpan anchor' }, { status: 500 });
  }
}

/**
 * DELETE /api/hijri/config?id=123
 */
export async function DELETE(request: Request) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    await ensureHijriDB();
    const { searchParams } = new URL(request.url);
    const id = parseInt(searchParams.get('id') || '', 10);
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ success: false, error: 'ID anchor tidak valid' }, { status: 400 });
    }

    await pool.execute('DELETE FROM kalender_hijriyah_awal_bulan WHERE id = ?', [id]);
    return NextResponse.json({ success: true, message: 'Anchor awal bulan berhasil dihapus' });
  } catch (err: any) {
    console.error('[DELETE /api/hijri/config]', err);
    return NextResponse.json({ success: false, error: err.message || 'Gagal menghapus anchor' }, { status: 500 });
  }
}
