'use client';

let cachedVapidKey: string | null = null;

export async function getVapidPublicKey(): Promise<string> {
  if (typeof window === 'undefined') return '';
  const buildTimeKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';
  if (buildTimeKey) return buildTimeKey;
  if (cachedVapidKey !== null) return cachedVapidKey;

  try {
    const res = await fetch('/api/push/subscribe', { cache: 'no-store' });
    const data = await res.json();
    if (res.ok && data?.publicKey) {
      cachedVapidKey = String(data.publicKey);
      return cachedVapidKey;
    }
  } catch (_) {}

  cachedVapidKey = '';
  return '';
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  return new Uint8Array([...rawData].map((char) => char.charCodeAt(0)));
}

export async function checkPushNotificationStatus(): Promise<{
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
}> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return { supported: false, permission: 'unsupported', subscribed: false };
  }

  try {
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    if (!registration) {
      return { supported: true, permission: Notification.permission, subscribed: false };
    }
    const existing = await registration.pushManager.getSubscription();
    return {
      supported: true,
      permission: Notification.permission,
      subscribed: Boolean(existing),
    };
  } catch {
    return { supported: true, permission: Notification.permission, subscribed: false };
  }
}

export async function syncPushSubscriptionToServer(): Promise<{
  ok: boolean;
  reason?: string;
}> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return { ok: false, reason: 'unsupported' };
  }

  if (Notification.permission !== 'granted') {
    return { ok: false, reason: 'not_granted' };
  }

  try {
    await navigator.serviceWorker.register('/sw.js').catch(() => {});
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    if (!registration) {
      return { ok: false, reason: 'sw_not_ready' };
    }

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const vapidPublicKey = await getVapidPublicKey();
      if (!vapidPublicKey) {
        return { ok: false, reason: 'missing_vapid' };
      }
      const keyBytes = urlBase64ToUint8Array(vapidPublicKey);
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes as BufferSource,
      });
    }

    const subJson = subscription.toJSON();
    if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
      return { ok: false, reason: 'invalid_subscription' };
    }

    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: subJson.endpoint,
        p256dh: subJson.keys.p256dh,
        auth: subJson.keys.auth,
      }),
    });

    if (!res.ok) {
      return { ok: false, reason: 'server_rejected' };
    }

    return { ok: true };
  } catch (err: any) {
    return { ok: false, reason: err?.message || 'sync_failed' };
  }
}

export async function enablePushNotificationWithPrompt(): Promise<{
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  reason?: string;
}> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return { ok: false, permission: 'unsupported', reason: 'Browser tidak mendukung Push Notification.' };
  }

  try {
    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission();
    }

    if (permission !== 'granted') {
      return {
        ok: false,
        permission,
        reason:
          permission === 'denied'
            ? 'Izin notifikasi diblokir browser. Buka Pengaturan Browser/HP -> Notifikasi untuk mengizinkan.'
            : 'Izin notifikasi belum diberikan.',
      };
    }

    const synced = await syncPushSubscriptionToServer();
    if (!synced.ok) {
      return {
        ok: false,
        permission,
        reason:
          synced.reason === 'missing_vapid'
            ? 'Kunci VAPID server belum dikonfigurasi (.env VAPID_PUBLIC_KEY).'
            : `Gagal menyambungkan push ke server (${synced.reason || 'unknown'}).`,
      };
    }

    return { ok: true, permission };
  } catch (err: any) {
    return {
      ok: false,
      permission: Notification.permission,
      reason: err?.message || 'Gagal mengaktifkan notifikasi.',
    };
  }
}
