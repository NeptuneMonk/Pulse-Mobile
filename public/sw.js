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
      title: 'Pulse',
      options: {
        body: 'Notifications are ready',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'pulse-ring-test',
        renotify: true,
        requireInteraction: false,
        data: { url: '/#app' },
      },
    };
  }
  return {
    title: 'Pulse',
    options: {
      body: 'Incoming call',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'pulse-ring',
      renotify: true,
      vibrate: [200, 100, 200],
      data: { url: '/#app' },
    },
  };
}

function parseClientUrl(client) {
  try {
    return new URL(client.url);
  } catch {
    return null;
  }
}

function isSameOriginClient(client) {
  const parsed = parseClientUrl(client);
  return Boolean(parsed && parsed.origin === self.location.origin);
}

function isPreferredPulseWindow(client) {
  const parsed = parseClientUrl(client);
  if (!parsed || parsed.origin !== self.location.origin) return false;
  if (parsed.pathname !== '/' && parsed.pathname !== '') return false;
  return parsed.hash === '' || parsed.hash === '#app';
}

function selectPulseWindow(windows) {
  const sameOrigin = [];
  for (const client of windows || []) {
    if (isSameOriginClient(client)) sameOrigin.push(client);
  }
  if (sameOrigin.length === 0) return null;
  return sameOrigin.find(isPreferredPulseWindow) || sameOrigin[0];
}

async function hasFocusedVisiblePulseWindow() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows || []) {
    if (!isSameOriginClient(client)) continue;
    if (client.focused === true && client.visibilityState === 'visible') return true;
  }
  return false;
}

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    const payload = parsePushPayload(event);
    const note = notificationForPayload(payload);
    const kind = payload && payload.t;
    // Chrome userVisibleOnly allows skipping a banner only when a same-origin
    // window is already focused and visible. Always show test alerts.
    if (kind !== 'test' && await hasFocusedVisiblePulseWindow()) {
      return;
    }
    await self.registration.showNotification(note.title, note.options);
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/#app';
  event.waitUntil((async () => {
    const fullUrl = new URL(target, self.location.origin).href;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = selectPulseWindow(windows);
    // Never navigate an already-open Pulse tab: a reload would tear down the
    // ringing screen and any live RTCPeerConnection.
    if (client && typeof client.focus === 'function') {
      try {
        await client.focus();
        return;
      } catch {
        // Open a window if focusing the existing tab fails.
      }
    }
    await self.clients.openWindow(fullUrl);
  })());
});
