import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth/jwt';
import { resolveToken } from '@/lib/auth/shortToken';

const BLOCKED_ATTENDANCE_ROLES = new Set([
  'wali_murid',
  'wali_alumni',
  'alumni',
  'tamu',
]);

export interface AttendanceAuthResult {
  authorized: boolean;
  status: 200 | 401 | 403;
  message?: string;
  mode?: 'cookie' | 'quick_token';
  user?: Record<string, any>;
  quickPayload?: {
    type: 'quick_absen';
    guru_id?: number;
    guru_nama?: string;
    jadwal_id: number;
    tipe: 'madin' | 'quran' | 'kegiatan' | string;
    date?: string;
  };
}

function isBlockedRole(role: unknown): boolean {
  const normalized = String(role || '').toLowerCase().trim();
  if (!normalized) return true;
  return BLOCKED_ATTENDANCE_ROLES.has(normalized);
}

/**
 * Memastikan request absensi/biometrik berasal dari operator pesantren yang sah
 * (cookie JWT login: admin, staff, guru, pengurus_asrama, pengasuh, petugas)
 * atau (opsional) token pintasan absen cepat (`quick_absen`) yang valid.
 */
export async function requireAttendanceOperator(
  request: Request,
  options: { allowQuickToken?: boolean } = {}
): Promise<AttendanceAuthResult> {
  const cookieStore = await cookies();
  const cookieToken = cookieStore.get('token')?.value;

  let cookieInvalidOrForbiddenStatus: 401 | 403 = 401;

  if (cookieToken) {
    const payload = verifyToken(cookieToken) as Record<string, any> | null;
    if (payload) {
      if (!isBlockedRole(payload.role)) {
        return {
          authorized: true,
          status: 200,
          mode: 'cookie',
          user: payload,
        };
      }
      cookieInvalidOrForbiddenStatus = 403;
    }
  }

  if (options.allowQuickToken) {
    const url = new URL(request.url);
    const quickToken =
      request.headers.get('x-quick-token')?.trim() ||
      url.searchParams.get('quick_token')?.trim() ||
      '';

    if (quickToken) {
      const qPayload = (await resolveToken(quickToken)) as Record<string, any> | null;
      if (qPayload && qPayload.type === 'quick_absen' && qPayload.jadwal_id && qPayload.tipe) {
        return {
          authorized: true,
          status: 200,
          mode: 'quick_token',
          quickPayload: {
            type: 'quick_absen',
            guru_id: qPayload.guru_id,
            guru_nama: qPayload.guru_nama,
            jadwal_id: Number(qPayload.jadwal_id),
            tipe: String(qPayload.tipe),
            date: qPayload.date,
          },
        };
      }
    }
  }

  if (cookieInvalidOrForbiddenStatus === 403) {
    return {
      authorized: false,
      status: 403,
      message: 'Akses ditolak: akun Anda tidak memiliki izin untuk fitur absensi ini.',
    };
  }

  return {
    authorized: false,
    status: 401,
    message: 'Sesi tidak valid atau belum login. Silakan login terlebih dahulu.',
  };
}
