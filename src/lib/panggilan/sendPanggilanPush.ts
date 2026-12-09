import pool from '@/lib/db';
import { RowDataPacket } from 'mysql2';
import { resolveAsrama } from '@/lib/auth/resolveAsrama';

function normalizeAsramaName(val?: string | null): string {
  if (!val) return '';
  return String(val)
    .toLowerCase()
    .replace(/^asrama\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SendPanggilanPushParams {
  callId: number;
  santriNama: string;
  namaKamar?: string | null;
  namaAsrama?: string | null;
  tujuan?: string | null;
  teksPanggilan: string;
  namaPemanggil?: string | null;
}

export async function sendPanggilanPushToPetugas(
  params: SendPanggilanPushParams
): Promise<{ sent: number; targeted: number }> {
  const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';
  const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
  const VAPID_EMAIL = process.env.VAPID_EMAIL || 'mailto:admin@ppmawar.or.id';
  const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://app.ppmawar.or.id';

  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    return { sent: 0, targeted: 0 };
  }

  try {
    // Pastikan tabel push_subscriptions tersedia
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
             u.id as user_id, u.username, u.nama, u.role, u.asrama
      FROM push_subscriptions ps
      JOIN users u ON ps.user_id = u.id
      WHERE LOWER(COALESCE(u.role, ps.user_role, '')) LIKE '%petugas_panggilan%'
    `);

    if (!rows || rows.length === 0) {
      return { sent: 0, targeted: 0 };
    }

    const santriAsramaNorm = normalizeAsramaName(params.namaAsrama);

    // Resolve asrama tiap user sekali saja per user_id
    const userAsramaCache = new Map<number, string>();
    const targets: RowDataPacket[] = [];

    for (const row of rows) {
      const roleLower = String(row.role || '').toLowerCase();
      if (roleLower === 'petugas_panggilan_umum') {
        targets.push(row);
        continue;
      }

      let resolvedAsrama = userAsramaCache.get(row.user_id);
      if (resolvedAsrama === undefined) {
        const rawAsrama = await resolveAsrama(
          row.user_id,
          row.role || 'petugas_panggilan',
          row.username || '',
          row.asrama || null
        );
        resolvedAsrama = normalizeAsramaName(rawAsrama);
        userAsramaCache.set(row.user_id, resolvedAsrama);
      }

      if (
        !resolvedAsrama ||
        resolvedAsrama === 'semua' ||
        !santriAsramaNorm ||
        resolvedAsrama === santriAsramaNorm
      ) {
        targets.push(row);
      }
    }

    if (targets.length === 0) {
      return { sent: 0, targeted: 0 };
    }

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const webpush = require('web-push');
    webpush.setVapidDetails(VAPID_EMAIL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

    const kamarLabel = [params.namaKamar, params.namaAsrama].filter(Boolean).join(' · ');
    const tujuanLabel = params.tujuan ? ` • Menuju: ${params.tujuan}` : '';
    const pemanggilLabel = params.namaPemanggil ? `Dari ${params.namaPemanggil}` : 'Panggilan Baru';
    const previewTeks =
      params.teksPanggilan.length > 140
        ? params.teksPanggilan.slice(0, 137) + '...'
        : params.teksPanggilan;

    const toaParams = new URLSearchParams();
    if (params.namaAsrama) toaParams.set('asrama', params.namaAsrama);
    toaParams.set('call_id', String(params.callId));
    toaParams.set('autoplay', '1');
    const toaPath = `/dashboard/panggilan/toa?${toaParams.toString()}`;
    const toaUrl = `${APP_URL}${toaPath}`;
    const tag = `panggilan_santri_${params.callId}`;

    const isPengumumanUmum = params.santriNama === 'Pengumuman TOA';
    const payload = JSON.stringify({
      title: isPengumumanUmum ? '📢 PENGUMUMAN TOA' : `📞 PANGGILAN SANTRI: ${params.santriNama}`,
      body: `${kamarLabel || (isPengumumanUmum ? 'Semua Asrama' : 'Pesantren')}${tujuanLabel}\n${pemanggilLabel}: "${previewTeks}"`,
      icon: '/icon-512-v2.png',
      badge: '/icon-192-v2.png',
      vibrate: [600, 200, 600, 200, 600, 350, 600, 200, 600, 200, 800],
      tag,
      renotify: true,
      requireInteraction: true,
      actions: [
        { action: 'open_toa', title: '🔊 Buka & Bunyikan TOA' },
        { action: 'mark_done', title: '✅ Tandai Selesai' },
      ],
      data: {
        type: 'panggilan_santri',
        callId: params.callId,
        santriNama: params.santriNama,
        namaKamar: params.namaKamar || '',
        namaAsrama: params.namaAsrama || '',
        teksPanggilan: params.teksPanggilan,
        url: toaPath,
        toaUrl,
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
              TTL: 300,
              topic: `panggilan_${params.callId}`.slice(0, 32),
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
    console.warn('[sendPanggilanPushToPetugas] Warning:', err);
    return { sent: 0, targeted: 0 };
  }
}
