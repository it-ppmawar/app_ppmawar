import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { resolveAsrama } from '@/lib/auth/resolveAsrama';
import {
  ALL_BELL_TARGET_ROLES,
  BellTargetRole,
  getNadaBelLabel,
  NadaBelId,
  normalizeAsramaName,
} from './bellChimes';

export interface SendBellPushParams {
  rutinKey: string;
  label: string;
  jam: string;
  nadaBel: NadaBelId;
  teksPanggilan?: string;
  targetAsrama?: string[]; // [] = semua, ['__umum__'] = umum, lainnya = nama asrama
  targetRoles?: BellTargetRole[];
}

export function userMatchesBellRoles(
  userRoleRaw: string | null | undefined,
  isPengurusAsrama: boolean | number | null | undefined,
  targetRoles: BellTargetRole[]
): boolean {
  if (!targetRoles || targetRoles.length === 0) return false;
  const r = String(userRoleRaw || '').toLowerCase().trim();
  const isPengurusFlag = Boolean(isPengurusAsrama);

  for (const target of targetRoles) {
    if (target === 'petugas_panggilan' && r.includes('petugas_panggilan')) return true;
    if (target === 'guru' && (r === 'guru' || (r.includes('guru') && !r.includes('pengurus')))) return true;
    if (target === 'pengurus_asrama' && (r.includes('pengurus_asrama') || r === 'pengurus' || isPengurusFlag)) return true;
    if (target === 'admin' && r === 'admin') return true;
    if (target === 'staff' && (r === 'staff' || r.startsWith('staff_'))) return true;
  }
  return false;
}

export async function sendBellPushNotification(
  params: SendBellPushParams
): Promise<{ sent: number; targeted: number }> {
  const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';
  const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
  const VAPID_EMAIL = process.env.VAPID_EMAIL || 'mailto:admin@ppmawar.or.id';
  const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://app.ppmawar.or.id';

  const roles = params.targetRoles && params.targetRoles.length > 0
    ? params.targetRoles
    : [...ALL_BELL_TARGET_ROLES];

  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || roles.length === 0) {
    return { sent: 0, targeted: 0 };
  }

  try {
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

    const [rows] = await pool.query<RowDataPacket[]>(`
      SELECT ps.endpoint, ps.p256dh, ps.auth_key,
             u.id as user_id, u.username, u.nama, u.role, u.asrama, u.is_pengurus_asrama
      FROM push_subscriptions ps
      JOIN users u ON ps.user_id = u.id
    `);

    if (!rows || rows.length === 0) {
      return { sent: 0, targeted: 0 };
    }

    const rawTargets = params.targetAsrama || [];
    const filterByAsrama = rawTargets.length > 0 && !rawTargets.includes('__umum__');
    const normalizedTargets = new Set(rawTargets.map((a) => normalizeAsramaName(a)).filter(Boolean));
    const umumOnly = rawTargets.length > 0 && rawTargets.every((a) => a === '__umum__');

    const userAsramaCache = new Map<number, string>();
    const targets: RowDataPacket[] = [];

    for (const row of rows) {
      const effectiveRole = String(row.role || '').toLowerCase();
      if (!userMatchesBellRoles(effectiveRole, row.is_pengurus_asrama, roles)) {
        continue;
      }

      // Filter asrama khusus untuk petugas_panggilan per-asrama & pengurus_asrama bila target spesifik
      const needsAsramaMatch =
        (filterByAsrama || umumOnly) &&
        ((effectiveRole.includes('petugas_panggilan') && effectiveRole !== 'petugas_panggilan_umum') ||
          effectiveRole.includes('pengurus_asrama'));

      if (needsAsramaMatch) {
        let userAsramaNorm = userAsramaCache.get(row.user_id);
        if (userAsramaNorm === undefined) {
          const raw = await resolveAsrama(
            Number(row.user_id),
            String(row.role || ''),
            String(row.username || ''),
            row.asrama || null
          );
          userAsramaNorm = normalizeAsramaName(raw);
          userAsramaCache.set(row.user_id, userAsramaNorm);
        }

        if (umumOnly) {
          if (userAsramaNorm && userAsramaNorm !== 'semua') continue;
        } else if (filterByAsrama) {
          if (
            userAsramaNorm &&
            userAsramaNorm !== 'semua' &&
            !normalizedTargets.has(userAsramaNorm)
          ) {
            continue;
          }
        }
      }

      targets.push(row);
    }

    if (targets.length === 0) {
      return { sent: 0, targeted: 0 };
    }

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const webpush = require('web-push');
    webpush.setVapidDetails(VAPID_EMAIL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

    const targetLabel =
      rawTargets.length === 0
        ? 'Semua Asrama'
        : rawTargets.map((t) => (t === '__umum__' ? 'TOA Umum' : t)).join(', ');

    const nadaLabel = getNadaBelLabel(params.nadaBel);
    const cleanTeks = String(params.teksPanggilan || '').trim();
    const preview = cleanTeks
      ? (cleanTeks.length > 130 ? `${cleanTeks.slice(0, 127)}...` : cleanTeks)
      : `Nada lonceng: ${nadaLabel}`;

    const tag = `bell_${params.rutinKey}_${params.jam}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);

    const payload = JSON.stringify({
      title: `🔔 ${params.label} (${params.jam} WIB)`,
      body: `${targetLabel} · ${preview}`,
      icon: '/icon-512-v2.png',
      badge: '/icon-192-v2.png',
      vibrate: [250, 120, 250, 120, 400],
      tag,
      renotify: true,
      requireInteraction: false,
      actions: [
        { action: 'open_bell', title: '🔔 Kelola Bell' },
        { action: 'open_toa', title: '🔊 Buka TOA' },
      ],
      data: {
        type: 'bell_madrasah',
        rutinKey: params.rutinKey,
        label: params.label,
        jam: params.jam,
        nadaBel: params.nadaBel,
        url: '/dashboard/panggilan/rutin',
        toaUrl: `${APP_URL}/dashboard/panggilan/toa`,
        tag,
      },
    });

    const results = await Promise.allSettled(
      targets.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth_key },
            },
            payload,
            {
              urgency: 'high',
              TTL: 180,
              topic: tag.slice(0, 32),
            }
          );
          return true;
        } catch (err: any) {
          if (err?.statusCode === 410 || err?.statusCode === 404) {
            await pool
              .execute('DELETE FROM push_subscriptions WHERE endpoint = ?', [sub.endpoint])
              .catch(() => {});
          }
          throw err;
        }
      })
    );

    const sent = results.filter((r) => r.status === 'fulfilled' && r.value === true).length;
    return { sent, targeted: targets.length };
  } catch (err) {
    console.warn('[sendBellPushNotification] Warning:', err);
    return { sent: 0, targeted: 0 };
  }
}
