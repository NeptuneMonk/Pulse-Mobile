/* Pulse Mobile ring notifications.
 * Lightweight push-only worker: no asset precache, so GitHub Pages
 * clients always fetch the current JS bundles from the network. */

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function parsePushPayload(event) {
  if (!event.data) return {};
  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // Empty or non-JSON payloads fall through to a generic ring alert.
  }
  try {
    const text = event.data.text();
    if (!text) return {};
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // Ignore malformed payloads.
  }
  return {};
}

function notificationForPayload(payload) {
  const kind = payload && payload.t;
  if (kind === 'test') {
    return {
      title: 'Pulse Mobile test alert',
      options: {
        body: 'Background ring notifications are active.',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'pulse-ring-test',
        renotify: true,
        data: { url: '/#app' },
      },
    };
  }
  return {
    title: 'Incoming Pulse call',
    options: {
      body: 'Tap to open Pulse Mobile and answer',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'pulse-ring',
      renotify: true,
      requireInteraction: true,
      vibrate: [300, 150, 300, 150, 300],
      data: { url: '/#app' },
    },
  };
}

self.addEventListener('push', (event) => {
  const payload = parsePushPayload(event);
  const note = notificationForPayload(payload);
  event.waitUntil(self.registration.showNotification(note.title, note.options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/#app';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      let sameOrigin = false;
      try {
        sameOrigin = new URL(client.url).origin === self.location.origin;
      } catch {
        sameOrigin = false;
      }
      if (!sameOrigin) continue;
      if (typeof client.navigate === 'function') {
        try {
          await client.navigate(target);
        } catch {
          // Focus the existing window even if navigation is blocked.
        }
      }
      if (typeof client.focus === 'function') {
        await client.focus();
      }
      return;
    }
    await self.clients.openWindow(target);
  })());
});
