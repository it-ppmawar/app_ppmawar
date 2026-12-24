import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { verifyToken } from '@/lib/auth/jwt';
import { getRequestToken } from '@/lib/auth/requestToken';
import { resolveAsrama } from '@/lib/auth/resolveAsrama';
import { normalizeAsramaName, sanitizeStringList, sanitizeTargetRoles } from '@/lib/panggilan/bellChimes';
import { ensurePanggilanRutinDB } from '@/lib/panggilan/ensurePanggilanRutinDB';
import { userMatchesBellRoles } from '@/lib/panggilan/sendBellPush';

export const dynamic = 'force-dynamic';

/**
 * Mengembalikan bell madrasah terbaru dalam 3 menit terakhir yang relevan
 * dengan role & asrama user saat ini, untuk ditampilkan sebagai banner toast in-app.
 */
export async function GET(request: Request) {
  try {
    const token = await getRequestToken(request);
    if (!token) return NextResponse.json({ success: true, item: null });

    const payload = verifyToken(token) as any;
    if (!payload) return NextResponse.json({ success: true, item: null });

    const role = String(payload.role || '');
    const isPengurusFlag = Boolean(payload.isPengurusAsrama || payload.is_pengurus_asrama);

    // Hanya peran penerima notifikasi bell yang perlu cek
    if (
      !userMatchesBellRoles(role, isPengurusFlag, [
        'petugas_panggilan',
        'guru',
        'pengurus_asrama',
        'admin',
        'staff',
      ])
    ) {
      return NextResponse.json({ success: true, item: null });
    }

    await ensurePanggilanRutinDB();

    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, rutin_key, tanggal, jam, label, sumber, nada_bel, mode_suara,
              teks_panggilan, target_asrama_list, target_roles,
              UNIX_TIMESTAMP(executed_at) as executed_epoch
       FROM panggilan_rutin_log
       WHERE executed_at >= DATE_SUB(NOW(), INTERVAL 3 MINUTE)
       ORDER BY id DESC
       LIMIT 5`
    );

    if (rows.length === 0) {
      return NextResponse.json({ success: true, item: null });
    }

    let userAsramaNorm = '';
    const roleLower = role.toLowerCase();
    const needsAsramaCheck =
      (roleLower.includes('petugas_panggilan') && roleLower !== 'petugas_panggilan_umum') ||
      roleLower.includes('pengurus_asrama');

    if (needsAsramaCheck) {
      const rawAsrama = await resolveAsrama(
        Number(payload.userId || payload.id || 0),
        role,
        String(payload.username || ''),
        payload.asrama || payload.namaAsrama || null
      );
      userAsramaNorm = normalizeAsramaName(rawAsrama);
    }

    for (const row of rows) {
      const targetRoles = sanitizeTargetRoles(row.target_roles);
      if (targetRoles.length > 0 && !userMatchesBellRoles(role, isPengurusFlag, targetRoles)) {
        continue;
      }

      if (needsAsramaCheck && userAsramaNorm && userAsramaNorm !== 'semua') {
        const targetAsramaList = sanitizeStringList(row.target_asrama_list);
        if (targetAsramaList.length > 0) {
          const matches = targetAsramaList.some((a) => normalizeAsramaName(a) === userAsramaNorm);
          if (!matches) continue;
        }
      }

      return NextResponse.json({
        success: true,
        item: {
          id: Number(row.id),
          rutin_key: row.rutin_key,
          tanggal: row.tanggal,
          jam: String(row.jam || '').slice(0, 5),
          label: row.label,
          sumber: row.sumber,
          nada_bel: row.nada_bel,
          mode_suara: row.mode_suara,
          teks_panggilan: row.teks_panggilan || '',
          executed_at_iso: row.executed_epoch ? new Date(Number(row.executed_epoch) * 1000).toISOString() : null,
        },
      });
    }

    return NextResponse.json({ success: true, item: null });
  } catch {
    return NextResponse.json({ success: true, item: null });
  }
}
