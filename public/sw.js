self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(clients.claim());
});

self.addEventListener('push', (event) => {
  if (!(self.Notification && self.Notification.permission === 'granted')) {
    return;
  }

  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { body: event.data?.text?.() || 'Ada pemberitahuan baru.' };
  }

  const title = data.title || 'Pemberitahuan PPMA';

  // Mendukung data sebagai object (baru) atau string URL (lama)
  const notifData = typeof data.data === 'object' && data.data !== null
    ? data.data
    : { url: data.url || data.data || '/dashboard', type: 'general' };

  const actions = data.actions || [];
  const isPanggilan = notifData.type === 'panggilan_santri';
  const isBell = notifData.type === 'bell_madrasah';

  const options = {
    body: data.body || 'Ada pembaruan absensi.',
    // icon: tampil di badan notifikasi (harus berlatarbelakang/square agar tidak gepeng di Android)
    icon: data.icon || '/icon-192-v2.png',
    // badge: ikon kecil monokrom di status bar (gunakan icon-192-v2 yang sudah ada bg lingkaran)
    badge: data.badge || '/icon-192-v2.png',
    vibrate: data.vibrate || (isPanggilan
      ? [600, 200, 600, 200, 600, 350, 600, 200, 600, 200, 800]
      : isBell
        ? [250, 120, 250, 120, 400]
        : [200, 100, 200, 100, 200, 100, 200]),
    data: notifData,
    requireInteraction: isBell ? Boolean(data.requireInteraction) : data.requireInteraction !== false,
    tag: data.tag || notifData.tag || notifData.type || 'general',
    renotify: Boolean(data.renotify || isPanggilan || isBell),
    silent: false,
    actions: actions,
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      // Jika halaman TOA sedang terbuka/background di memory, beri tahu agar langsung cek antrian
      isPanggilan
        ? clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            clientList.forEach((client) => {
              try {
                const cUrl = new URL(client.url);
                if (cUrl.pathname.startsWith('/dashboard/panggilan/toa')) {
                  client.postMessage({
                    type: 'NEW_PANGGILAN_PUSH',
                    callId: notifData.callId,
                    payload: notifData,
                  });
                }
              } catch (_) {}
            });
          })
        : Promise.resolve(),
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  const notifData = event.notification.data || {};
  const action = event.action;

  // Aksi cepat dari notifikasi panggilan: tandai selesai tanpa perlu buka halaman
  if (action === 'mark_done' && notifData && notifData.callId) {
    event.notification.close();
    event.waitUntil(
      fetch(`/api/panggilan/${encodeURIComponent(notifData.callId)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'selesai' }),
      }).catch(() => {})
    );
    return;
  }

  // Untuk aksi input absen: JANGAN tutup notifikasi dulu.
  // Notifikasi akan ditutup secara manual oleh halaman setelah absen berhasil disubmit,
  // atau secara otomatis saat jadwal sudah lewat / tidak aktif.
  if (action !== 'open_absen') {
    event.notification.close();
  }

  // Tentukan URL tujuan berdasarkan action yang diklik
  let targetUrl = '/dashboard';

  if (typeof notifData === 'string') {
    // Backward compat: data lama berupa string URL
    targetUrl = notifData;
  } else {
    if (action === 'open_absen' && notifData.quickUrl) {
      targetUrl = notifData.quickUrl;
    } else if (action === 'open_toa' && (notifData.toaUrl || notifData.url)) {
      targetUrl = notifData.toaUrl || notifData.url;
    } else if (action === 'open_bell' && notifData.url) {
      targetUrl = notifData.url;
    } else if (action === 'open_rekap' && notifData.rekapUrl) {
      targetUrl = notifData.rekapUrl;
    } else if (action === 'open_nilai' && notifData.nilaiUrl) {
      targetUrl = notifData.nilaiUrl;
    } else if (action === 'open_tagihan' && notifData.tagihanUrl) {
      targetUrl = notifData.tagihanUrl;
    } else if (notifData.url) {
      targetUrl = notifData.url;
    }
  }

  // Pastikan URL absolut (mulai dengan http atau /)
  if (!targetUrl.startsWith('http') && !targetUrl.startsWith('/')) {
    targetUrl = '/' + targetUrl;
  }

  const isPanggilanClick = notifData && notifData.type === 'panggilan_santri';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // Khusus notifikasi panggilan: jika sudah ada tab TOA, fokuskan langsung TANPA reload agar AudioContext tidak ter-reset
      if (isPanggilanClick) {
        for (const client of clientList) {
          try {
            const clientUrl = new URL(client.url);
            if (clientUrl.pathname.startsWith('/dashboard/panggilan/toa')) {
              return client.focus().then((focused) => {
                (focused || client).postMessage({
                  type: 'OPEN_AND_PLAY_CALL',
                  callId: notifData.callId,
                  payload: notifData,
                });
              });
            }
          } catch (_) {}
        }
      }

      // Coba fokus window yang sudah ada dan navigasi ke URL tujuan
      for (const client of clientList) {
        const clientUrl = new URL(client.url);

        if (
          clientUrl.pathname.startsWith('/dashboard') ||
          clientUrl.pathname.startsWith('/absen') ||
          clientUrl.pathname.startsWith('/rekap') ||
          clientUrl.pathname.startsWith('/rekapitulasi')
        ) {
          if ('navigate' in client) {
            return client.navigate(targetUrl).then((c) => c && c.focus());
          }
          return client.focus().then(() => {
            client.postMessage({ type: 'NAVIGATE', url: targetUrl });
          });
        }
      }
      // Tidak ada window yang cocok, buka window baru
      return clients.openWindow(targetUrl);
    })
  );
});

// Handle pesan dari client (misalnya untuk dismiss notifikasi)
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'DISMISS_NOTIFICATION') {
    const tag = event.data.tag;
    if (tag) {
      self.registration.getNotifications({ tag }).then((notifications) => {
        notifications.forEach((n) => n.close());
      });
    }
  }
});
