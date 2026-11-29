import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { RowDataPacket } from 'mysql2';

export const dynamic = 'force-dynamic';

async function ensurePushSubscriptionsTable() {
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id           INT AUTO_INCREMENT PRIMARY KEY,
      user_id      INT NOT NULL,
      user_role    VARCHAR(50),
      user_nama    VARCHAR(255),
      endpoint     TEXT NOT NULL,
      p256dh       TEXT NOT NULL,
      auth_key     TEXT NOT NULL,
      created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_user_endpoint (user_id, endpoint(500))
    )
  `);
}

// GET — Kembalikan VAPID Public Key runtime (aman karena memang kunci publik client PushManager)
export async function GET() {
  const publicKey = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';
  return NextResponse.json({
    success: true,
    configured: Boolean(publicKey),
    publicKey,
  });
}

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const userId = payload.userId || payload.id;
    if (!userId) return NextResponse.json({ error: 'User tidak valid' }, { status: 400 });

    const body = await request.json();
    const { endpoint, p256dh, auth } = body;

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json({ error: 'Data subscription tidak lengkap' }, { status: 400 });
    }

    await ensurePushSubscriptionsTable();

    // Ambil role & nama terbaru dari DB jika tersedia (agar akun yang baru diubah role-nya langsung sinkron)
    let latestRole = String(payload.role || '');
    let latestName = String(payload.username || '');
    try {
      const [uRows] = await pool.execute<RowDataPacket[]>(
        'SELECT role, nama, username FROM users WHERE id = ? LIMIT 1',
        [userId]
      );
      if (uRows.length > 0) {
        if (uRows[0].role) latestRole = String(uRows[0].role);
        latestName = String(uRows[0].nama || uRows[0].username || latestName);
      }
    } catch (_) {}

    // Jika perangkat/browser yang sama sebelumnya dipakai akun lain, arahkan endpoint ke akun yang aktif login sekarang
    try {
      await pool.execute(
        `DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id != ?`,
        [endpoint, userId]
      );
    } catch (_) {}

    // Simpan atau update subscription
    await pool.execute(
      `INSERT INTO push_subscriptions (user_id, user_role, user_nama, endpoint, p256dh, auth_key)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         user_role = VALUES(user_role),
         user_nama = VALUES(user_nama),
         p256dh = VALUES(p256dh),
         auth_key = VALUES(auth_key),
         updated_at = CURRENT_TIMESTAMP`,
      [
        userId,
        latestRole,
        latestName,
        endpoint,
        p256dh,
        auth,
      ]
    );

    return NextResponse.json({ success: true, message: 'Subscription tersimpan' });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const userId = payload.userId || payload.id;
    const body = await request.json();
    const { endpoint } = body;

    if (!endpoint) {
      return NextResponse.json({ error: 'Endpoint tidak diberikan' }, { status: 400 });
    }

    await pool.execute(
      `DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`,
      [userId, endpoint]
    );

    return NextResponse.json({ success: true, message: 'Subscription dihapus' });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
