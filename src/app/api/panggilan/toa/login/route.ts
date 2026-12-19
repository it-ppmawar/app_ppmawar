import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import bcrypt from 'bcryptjs';
import { signToken, verifyToken } from '@/lib/auth/jwt';
import { getRequestToken } from '@/lib/auth/requestToken';
import { resolveAsrama } from '@/lib/auth/resolveAsrama';
import { ensureUserColumns } from '@/lib/ensureColumns';
import { logAudit } from '@/lib/audit';
import { RowDataPacket } from 'mysql2';

function isToaAllowedRole(role: string): boolean {
  const lower = (role || '').toLowerCase();
  return ['admin', 'staff', 'petugas_panggilan'].some((r) => lower.includes(r));
}

function normalizeToaRole(dbRole: string, username: string, nama: string, asrama: string | null): string {
  const role = dbRole || '';
  const uname = (username || '').toLowerCase();
  const rname = (nama || '').toLowerCase();

  if (
    uname.includes('petugas_panggilan_asrama') ||
    (uname.includes('petugas_panggilan') && (asrama || uname.includes('asrama') || rname.includes('asrama')))
  ) {
    return 'petugas_panggilan';
  }
  if (
    uname === 'petugas_panggilan' ||
    uname === 'petugas_panggilan_umum' ||
    rname === 'petugas pemanggilan santri (umum)'
  ) {
    return 'petugas_panggilan_umum';
  }
  return role;
}

async function fetchAsramaOptions(): Promise<string[]> {
  const found = new Set<string>();

  try {
    const [petugasRows] = await pool.execute<RowDataPacket[]>(
      `SELECT DISTINCT asrama FROM users
       WHERE role LIKE '%petugas_panggilan%'
         AND asrama IS NOT NULL
         AND TRIM(asrama) != ''
         AND LOWER(TRIM(asrama)) != 'semua'
       ORDER BY asrama ASC`
    );
    for (const r of petugasRows) {
      const val = String(r.asrama || '').trim();
      if (val) found.add(val.startsWith('Asrama ') ? val : `Asrama ${val}`);
    }
  } catch {
    // Non-fatal
  }

  try {
    const [kamarRows] = await pool.execute<RowDataPacket[]>(
      `SELECT DISTINCT nama_asrama FROM kamar
       WHERE nama_asrama IS NOT NULL AND TRIM(nama_asrama) != ''
       ORDER BY nama_asrama ASC`
    );
    for (const r of kamarRows) {
      const val = String(r.nama_asrama || '').trim();
      if (val) found.add(val);
    }
  } catch {
    // Non-fatal
  }

  return Array.from(found).sort((a, b) => a.localeCompare(b, 'id'));
}

async function buildUserPayload(
  userId: number,
  username: string,
  nama: string,
  role: string,
  rawAsrama: string | null
) {
  const roleLower = (role || '').toLowerCase();
  const isAdminOrStaff = roleLower === 'admin' || roleLower === 'staff';
  const isUmum = roleLower === 'petugas_panggilan_umum';

  let resolvedAsrama: string | null = null;
  if (!isUmum) {
    resolvedAsrama = await resolveAsrama(userId, role, username, rawAsrama);
  }
  const cleanAsrama =
    resolvedAsrama && resolvedAsrama.toLowerCase() !== 'semua' && resolvedAsrama !== 'putra' && resolvedAsrama !== 'putri'
      ? resolvedAsrama
      : '';

  const lockedAsrama = !isAdminOrStaff && !isUmum && cleanAsrama ? cleanAsrama : '';

  return {
    id: userId,
    username,
    nama: nama || username,
    role,
    asrama: cleanAsrama,
    lockedAsrama,
  };
}

// GET — Segarkan profil & daftar asrama untuk APK Android TOA (Bearer atau Cookie)
export async function GET(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const payload = verifyToken(token) as any;
    if (!payload) {
      return NextResponse.json({ error: 'Token tidak valid atau kedaluwarsa' }, { status: 401 });
    }

    await ensureUserColumns();

    const userId = Number(payload.userId || payload.id || 0);
    let username = String(payload.username || '');
    let nama = String(payload.nama || username);
    let role = String(payload.role || '');
    let rawAsrama: string | null = payload.asrama || payload.namaAsrama || null;

    if (userId > 0) {
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT u.id, u.username, u.nama, u.role, u.asrama, k.nama_asrama
         FROM users u
         LEFT JOIN kamar k ON u.kamar_id = k.kamar_id
         WHERE u.id = ? LIMIT 1`,
        [userId]
      );
      if (rows.length > 0) {
        const u = rows[0];
        username = u.username || username;
        nama = u.nama || nama;
        rawAsrama = u.asrama || u.nama_asrama || rawAsrama;
        role = normalizeToaRole(u.role || role, username, nama, u.asrama || null);
      }
    }

    if (!isToaAllowedRole(role)) {
      return NextResponse.json({ error: 'Akun ini tidak memiliki akses perangkat TOA' }, { status: 403 });
    }

    const user = await buildUserPayload(userId, username, nama, role, rawAsrama);
    const asramaList = await fetchAsramaOptions();

    return NextResponse.json({ success: true, user, asramaList });
  } catch (error: any) {
    console.error('[API TOA Login GET]', error?.message || error);
    return NextResponse.json({ error: error?.message || 'Server error' }, { status: 500 });
  }
}

// POST — Login perangkat penerima APK Android TOA (token JWT berlaku 365 hari)
export async function POST(request: Request) {
  try {
    await ensureUserColumns();

    const body = await request.json().catch(() => ({}));
    const cleanUsername = String(body.username || '').trim();
    const cleanPassword = String(body.password || '').trim();

    if (!cleanUsername || !cleanPassword) {
      return NextResponse.json({ error: 'Username dan password wajib diisi' }, { status: 400 });
    }

    const [users] = await pool.execute<RowDataPacket[]>(
      `SELECT u.id, u.username, u.password, u.role, u.nama, u.kamar_id, u.asrama,
              u.is_pengasuh, u.is_pengurus_asrama, k.nama_asrama
       FROM users u
       LEFT JOIN kamar k ON u.kamar_id = k.kamar_id
       WHERE u.username = ?
       ORDER BY (CASE WHEN u.role != 'wali_murid' THEN 0 ELSE 1 END) ASC
       LIMIT 1`,
      [cleanUsername]
    );

    if (users.length === 0) {
      return NextResponse.json({ error: 'Username tidak ditemukan' }, { status: 401 });
    }

    const userRow = users[0];
    const storedPassword = String(userRow.password || '');
    const isHashed = storedPassword.length > 20;
    const validPassword = isHashed
      ? await bcrypt.compare(cleanPassword, storedPassword)
      : cleanPassword === storedPassword;

    if (!validPassword) {
      return NextResponse.json({ error: 'Password salah' }, { status: 401 });
    }

    const effectiveRole = normalizeToaRole(
      userRow.role || '',
      userRow.username || '',
      userRow.nama || '',
      userRow.asrama || null
    );

    if (!isToaAllowedRole(effectiveRole)) {
      return NextResponse.json(
        { error: 'Hanya akun Petugas Panggilan, Staff, atau Admin yang bisa masuk ke APK TOA.' },
        { status: 403 }
      );
    }

    const userPayload = await buildUserPayload(
      userRow.id,
      userRow.username,
      userRow.nama || userRow.username,
      effectiveRole,
      userRow.asrama || userRow.nama_asrama || null
    );

    const jwtPayload = {
      userId: userRow.id,
      username: userRow.username,
      role: effectiveRole,
      guruId: null,
      muridId: null,
      kamarId: userRow.kamar_id || null,
      namaAsrama: userRow.nama_asrama || null,
      asrama: userPayload.asrama || null,
      isPengasuh: !!userRow.is_pengasuh,
      isPengurusAsrama: !!userRow.is_pengurus_asrama,
      source: 'android_toa',
    };

    const token = signToken(jwtPayload, '365d');
    const asramaList = await fetchAsramaOptions();

    const ipAddress =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      '';
    logAudit({
      userId: userRow.id,
      userNama: userPayload.nama,
      userRole: effectiveRole,
      aksi: 'login',
      tabel: 'users',
      recordId: userRow.id,
      keterangan: `Login APK Android TOA sebagai ${effectiveRole} (username: ${userRow.username})`,
      ipAddress,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: 'Login APK TOA berhasil',
      token,
      user: userPayload,
      asramaList,
    });
  } catch (error: any) {
    console.error('[API TOA Login POST]', error?.message || error);
    return NextResponse.json({ error: error?.message || 'Terjadi kesalahan server' }, { status: 500 });
  }
}
