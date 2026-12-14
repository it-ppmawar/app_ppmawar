import { NextRequest, NextResponse } from 'next/server';
import { RowDataPacket } from 'mysql2';
import db from '@/lib/db';
import { requireAttendanceOperator } from '@/lib/auth/attendanceAuth';
import { ensureLogScanAbsenDB } from '@/lib/db/ensureLogScanAbsenDB';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAttendanceOperator(request);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, message: auth.message },
        { status: auth.status }
      );
    }

    const ready = await ensureLogScanAbsenDB(db);
    if (!ready) {
      return NextResponse.json(
        { success: false, message: 'Tabel riwayat scan belum siap.' },
        { status: 500 }
      );
    }

    const { searchParams } = new URL(request.url);
    const todayWIB = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const tanggalParam = (searchParams.get('tanggal') || '').trim();
    const tanggal = /^\d{4}-\d{2}-\d{2}$/.test(tanggalParam) ? tanggalParam : todayWIB;

    const metodeParam = (searchParams.get('metode') || 'all').toLowerCase().trim();
    const rawLimit = parseInt(searchParams.get('limit') || '50', 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 50;

    // 1. Ringkasan hari ini (lintas semua metode agar statistik selalu akurat)
    const [summaryRows] = await db.query<RowDataPacket[]>(
      `SELECT
        COUNT(*) AS total_scans,
        SUM(CASE WHEN status = 'BERHASIL' THEN 1 ELSE 0 END) AS total_berhasil,
        SUM(CASE WHEN status = 'SUDAH_ABSEN' THEN 1 ELSE 0 END) AS total_sudah_absen,
        SUM(CASE WHEN status IN ('IZIN_SAKIT', 'TIDAK_ADA_JADWAL', 'MODE_LIBUR', 'TIDAK_DITEMUKAN', 'ERROR') THEN 1 ELSE 0 END) AS total_ditolak,
        SUM(CASE WHEN metode IN ('qr', 'scanner') THEN 1 ELSE 0 END) AS total_qr,
        SUM(CASE WHEN metode = 'face' THEN 1 ELSE 0 END) AS total_face
       FROM log_scan_absen
       WHERE tanggal = ?`,
      [tanggal]
    );
    const s = summaryRows?.[0] || {};

    // 2. Daftar riwayat terbaru sesuai filter metode
    let whereSql = 'WHERE tanggal = ?';
    const queryParams: any[] = [tanggal];
    if (metodeParam === 'qr') {
      whereSql += ` AND metode IN ('qr', 'scanner')`;
    } else if (metodeParam === 'face') {
      whereSql += ` AND metode = 'face'`;
    } else if (metodeParam === 'scanner') {
      whereSql += ` AND metode = 'scanner'`;
    }

    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT id, tanggal, waktu_scan, tipe_subjek, murid_id, guru_id, kode_scan,
              nama, nis, kamar, asrama, foto, metode, target_kategori,
              jadwal_ringkasan, status, pesan, operator
       FROM log_scan_absen
       ${whereSql}
       ORDER BY id DESC
       LIMIT ?`,
      [...queryParams, limit]
    );

    return NextResponse.json({
      success: true,
      tanggal,
      summary: {
        totalScans: Number(s.total_scans || 0),
        totalBerhasil: Number(s.total_berhasil || 0),
        totalSudahAbsen: Number(s.total_sudah_absen || 0),
        totalDitolak: Number(s.total_ditolak || 0),
        totalQr: Number(s.total_qr || 0),
        totalFace: Number(s.total_face || 0),
      },
      data: rows || [],
    });
  } catch (err: any) {
    console.error('GET /api/scan-absen/riwayat error:', err);
    return NextResponse.json(
      { success: false, message: 'Gagal memuat riwayat scan: ' + (err?.message || 'Server error') },
      { status: 500 }
    );
  }
}
