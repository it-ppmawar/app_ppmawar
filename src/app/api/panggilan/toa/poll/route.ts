import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { verifyToken } from '@/lib/auth/jwt';
import { getRequestToken } from '@/lib/auth/requestToken';
import { resolveAsrama } from '@/lib/auth/resolveAsrama';
import { getBellScheduleVersion } from '@/lib/panggilan/ensurePanggilanRutinDB';
import { RowDataPacket } from 'mysql2';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_PER_POLL = 3;
const STALE_DIBACAKAN_SECONDS = 90;

function isToaAllowedRole(role: string): boolean {
  const lower = (role || '').toLowerCase();
  return ['admin', 'staff', 'petugas_panggilan'].some((r) => lower.includes(r));
}

function formatWibHHMM(value: unknown): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

/**
 * Atomic HTTP polling fallback untuk APK Android TOA saat koneksi SSE
 * terputus/dibekukan sementara oleh Doze mode atau jaringan seluler.
 * Menggunakan logika klaim atomik yang identik dengan /api/panggilan/stream.
 */
export async function POST(request: Request) {
  let connection: any = null;
  try {
    const token = await getRequestToken(request);
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const payload = verifyToken(token) as any;
    if (!payload) {
      return NextResponse.json({ error: 'Token tidak valid atau kedaluwarsa' }, { status: 401 });
    }

    const role = String(payload.role || '');
    if (!isToaAllowedRole(role)) {
      return NextResponse.json({ error: 'Akses ditolak' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const deviceId = String(body.device_id || '').trim().slice(0, 100);
    let targetAsrama = String(body.asrama || '').trim();

    const roleLower = role.toLowerCase();
    const isAdminOrStaff = roleLower === 'admin' || roleLower === 'staff';
    const isUmum = roleLower === 'petugas_panggilan_umum';

    if (!isAdminOrStaff && !isUmum) {
      const resolved = await resolveAsrama(
        Number(payload.userId || payload.id || 0),
        role,
        String(payload.username || ''),
        payload.asrama || payload.namaAsrama || null
      );
      if (resolved && resolved.toLowerCase() !== 'semua' && resolved !== 'putra' && resolved !== 'putri') {
        targetAsrama = resolved;
      }
    }

    const userAgent = request.headers.get('user-agent') || 'PpMawarTOA-Android';
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded ? forwarded.split(',')[0].trim() : '127.0.0.1';

    connection = await (pool as any).getConnection();
    await connection.beginTransaction();

    // Perbarui last_seen perangkat sekaligus dalam satu request agar hemat daya & kuota saat Doze
    if (deviceId) {
      try {
        await connection.execute(
          `INSERT INTO panggilan_devices (device_id, nama_asrama, last_seen, user_agent, ip_address)
           VALUES (?, ?, NOW(), ?, ?)
           ON DUPLICATE KEY UPDATE
             nama_asrama = VALUES(nama_asrama),
             last_seen = NOW(),
             user_agent = VALUES(user_agent),
             ip_address = VALUES(ip_address)`,
          [deviceId, targetAsrama || null, userAgent.substring(0, 300), ip]
        );
      } catch {
        // Non-fatal jika tabel belum ada
      }
    }

    // 1. Stale recovery identik dengan SSE (> 90 detik)
    await connection.execute(
      `UPDATE panggilan_santri
       SET status = 'pending', dibacakan_at = NULL
       WHERE status = 'dibacakan'
         AND dibacakan_at < DATE_SUB(NOW(), INTERVAL ${STALE_DIBACAKAN_SECONDS} SECOND)
         AND DATE(created_at) = CURDATE()`
    );

    // 2. Filter asrama identik dengan SSE (fallback terima pengumuman umum bila tidak ada TOA umum online)
    let asramaWhere = '';
    if (targetAsrama) {
      let hasOnlineUmumToa = false;
      try {
        const [umumDevRows] = await connection.execute(
          `SELECT 1 FROM panggilan_devices
           WHERE (nama_asrama IS NULL OR nama_asrama = '')
             AND last_seen >= DATE_SUB(NOW(), INTERVAL 60 SECOND)
           LIMIT 1`
        );
        hasOnlineUmumToa = (umumDevRows as RowDataPacket[]).length > 0;
      } catch {
        // Non-fatal
      }

      asramaWhere = hasOnlineUmumToa
        ? `AND nama_asrama = ${connection.escape(targetAsrama)}`
        : `AND (nama_asrama = ${connection.escape(targetAsrama)} OR nama_asrama IS NULL OR nama_asrama = '')`;
    }

    // 3. SELECT pending FIFO + klaim atomik
    const [pendingRaw] = await connection.execute(
      `SELECT * FROM panggilan_santri
       WHERE status = 'pending'
       ${asramaWhere}
       ORDER BY id ASC
       LIMIT ${MAX_PER_POLL}`
    );
    const pending = pendingRaw as RowDataPacket[];

    const claimed = [];
    if (pending.length > 0) {
      const ids = pending.map((r: any) => r.id);
      const placeholders = ids.map(() => '?').join(',');

      await connection.execute(
        `UPDATE panggilan_santri
         SET status = 'dibacakan', dibacakan_at = NOW()
         WHERE id IN (${placeholders})`,
        ids
      );

      for (const row of pending) {
        claimed.push({
          ...row,
          jam_panggilan: formatWibHHMM(row.created_at),
          status: 'dibacakan',
          _device_id: deviceId || 'http_poll',
          _claimed_at: new Date().toISOString(),
        });
      }
    }

    await connection.commit();

    const bellScheduleVersion = await getBellScheduleVersion();

    return NextResponse.json({
      success: true,
      server_time: new Date().toISOString(),
      asrama: targetAsrama || 'semua',
      bell_schedule_version: bellScheduleVersion,
      count: claimed.length,
      data: claimed,
    });
  } catch (error: any) {
    if (connection) {
      try {
        await connection.rollback();
      } catch {
        // Abaikan
      }
    }
    console.error('[API TOA Poll POST]', error?.message || error);
    return NextResponse.json({ error: error?.message || 'Server error' }, { status: 500 });
  } finally {
    if (connection) connection.release();
  }
}
