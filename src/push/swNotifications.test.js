import fs from 'fs';
import path from 'path';
import vm from 'vm';

function loadWorker() {
  const listeners = {};
  const shown = [];
  const self = {
    addEventListener(type, handler) {
      listeners[type] = handler;
    },
    skipWaiting: async () => {},
    clients: {
      claim: async () => {},
      matchAll: async () => [],
      openWindow: async () => {},
    },
    registration: {
      showNotification: async (title, options) => {
        shown.push({ title, options });
      },
    },
    location: { origin: 'https://pulsemobile.app' },
  };
  const source = fs.readFileSync(path.join(__dirname, '../../public/sw.js'), 'utf8');
  vm.runInNewContext(source, { self, URL, console });
  return { listeners, shown };
}

async function pushPayload(payload) {
  const worker = loadWorker();
  const event = {
    data: {
      json: () => payload,
      text: () => JSON.stringify(payload),
    },
    waitUntil(promise) {
      this.pending = promise;
    },
  };
  worker.listeners.push(event);
  await event.pending;
  return worker.shown[0];
}

test('notification icons referenced by the service worker exist in public/', () => {
  expect(fs.existsSync(path.join(__dirname, '../../public/icon-192.png'))).toBe(true);
});

test('ring notifications use calm Pulse copy and a short vibration', async () => {
  const note = await pushPayload({ t: 'ring' });
  expect(note.title).toBe('Pulse');
  expect(note.options.body).toBe('Incoming call');
  expect(note.options.icon).toBe('/icon-192.png');
  expect(note.options.tag).toBe('pulse-ring');
  expect(note.options.renotify).toBe(true);
  expect(note.options.requireInteraction).toBeUndefined();
  expect(note.options.vibrate).toEqual([200, 100, 200]);
  expect(note.options.data).toEqual({ url: '/#app' });
  expect(note.options.body).not.toMatch(/Tap to open/i);
});

test('fallback ring notifications use the same calm copy', async () => {
  const note = await pushPayload({});
  expect(note.title).toBe('Pulse');
  expect(note.options.body).toBe('Incoming call');
  expect(note.options.tag).toBe('pulse-ring');
});

test('test notifications avoid alert wording and do not require interaction', async () => {
  const note = await pushPayload({ t: 'test' });
  expect(note.title).toBe('Pulse');
  expect(note.options.body).toBe('Notifications are ready');
  expect(note.options.requireInteraction).toBe(false);
  expect(`${note.title} ${note.options.body}`).not.toMatch(/alert/i);
});
