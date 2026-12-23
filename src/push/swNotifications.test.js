import fs from 'fs';
import path from 'path';
import vm from 'vm';

function makeClient({
  url = 'https://pulsemobile.app/#app',
  focused = false,
  visibilityState = 'hidden',
  focusImpl,
} = {}) {
  const client = {
    url,
    focused,
    visibilityState,
    navigate: jest.fn(async () => client),
    focus: jest.fn(focusImpl || (async () => client)),
  };
  return client;
}

function loadWorker({ windows = [] } = {}) {
  const listeners = {};
  const shown = [];
  const opened = [];
  const matchAll = jest.fn(async () => windows);
  const openWindow = jest.fn(async (url) => {
    opened.push(url);
    return { url };
  });
  const self = {
    addEventListener(type, handler) {
      listeners[type] = handler;
    },
    skipWaiting: async () => {},
    clients: {
      claim: async () => {},
      matchAll,
      openWindow,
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
  return { listeners, shown, opened, matchAll, openWindow, self };
}

async function pushPayload(payload, options) {
  const worker = loadWorker(options);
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
  return { worker, note: worker.shown[0] };
}

async function clickNotification(worker, data = { url: '/#app' }) {
  const event = {
    notification: {
      close: jest.fn(),
      data,
    },
    waitUntil(promise) {
      this.pending = promise;
    },
  };
  worker.listeners.notificationclick(event);
  await event.pending;
  return event;
}

test('notification icons referenced by the service worker exist in public/', () => {
  expect(fs.existsSync(path.join(__dirname, '../../public/icon-192.png'))).toBe(true);
});

test('ring notifications use calm Pulse copy and a short vibration', async () => {
  const { note } = await pushPayload({ t: 'ring' });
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
  const { note } = await pushPayload({});
  expect(note.title).toBe('Pulse');
  expect(note.options.body).toBe('Incoming call');
  expect(note.options.tag).toBe('pulse-ring');
});

test('test notifications avoid alert wording and do not require interaction', async () => {
  const { note } = await pushPayload({ t: 'test' });
  expect(note.title).toBe('Pulse');
  expect(note.options.body).toBe('Notifications are ready');
  expect(note.options.requireInteraction).toBe(false);
  expect(`${note.title} ${note.options.body}`).not.toMatch(/alert/i);
});

test('ring push skips the banner when a same-origin window is focused and visible', async () => {
  const client = makeClient({ focused: true, visibilityState: 'visible' });
  const { worker, note } = await pushPayload({ t: 'ring' }, { windows: [client] });
  expect(note).toBeUndefined();
  expect(worker.shown).toHaveLength(0);
  expect(worker.matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
});

test('ring push still shows when the same-origin window is visible but not focused', async () => {
  const client = makeClient({ focused: false, visibilityState: 'visible' });
  const { note } = await pushPayload({ t: 'ring' }, { windows: [client] });
  expect(note.options.body).toBe('Incoming call');
});

test('ring push still shows when the same-origin window is focused but hidden', async () => {
  const client = makeClient({ focused: true, visibilityState: 'hidden' });
  const { note } = await pushPayload({ t: 'ring' }, { windows: [client] });
  expect(note.options.body).toBe('Incoming call');
});

test('test push always shows even when Pulse is focused and visible', async () => {
  const client = makeClient({ focused: true, visibilityState: 'visible' });
  const { note } = await pushPayload({ t: 'test' }, { windows: [client] });
  expect(note.options.body).toBe('Notifications are ready');
});

test('notificationclick focuses an open Pulse tab without navigating it', async () => {
  const client = makeClient({ url: 'https://pulsemobile.app/#app' });
  const worker = loadWorker({ windows: [client] });
  await clickNotification(worker);
  expect(worker.matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
  expect(client.focus).toHaveBeenCalledTimes(1);
  expect(client.navigate).not.toHaveBeenCalled();
  expect(worker.openWindow).not.toHaveBeenCalled();
});

test('notificationclick prefers a Pulse window already at / or /#app', async () => {
  const other = makeClient({ url: 'https://pulsemobile.app/about' });
  const preferred = makeClient({ url: 'https://pulsemobile.app/' });
  const worker = loadWorker({ windows: [other, preferred] });
  await clickNotification(worker);
  expect(preferred.focus).toHaveBeenCalledTimes(1);
  expect(other.focus).not.toHaveBeenCalled();
  expect(preferred.navigate).not.toHaveBeenCalled();
  expect(other.navigate).not.toHaveBeenCalled();
  expect(worker.openWindow).not.toHaveBeenCalled();
});

test('notificationclick opens the absolute Pulse URL when no same-origin window exists', async () => {
  const foreign = makeClient({ url: 'https://example.com/' });
  const worker = loadWorker({ windows: [foreign] });
  await clickNotification(worker);
  expect(foreign.focus).not.toHaveBeenCalled();
  expect(foreign.navigate).not.toHaveBeenCalled();
  expect(worker.openWindow).toHaveBeenCalledWith('https://pulsemobile.app/#app');
});

test('notificationclick opens the absolute Pulse URL when focusing the open tab fails', async () => {
  const client = makeClient({
    focusImpl: async () => {
      throw new Error('focus blocked');
    },
  });
  const worker = loadWorker({ windows: [client] });
  await clickNotification(worker);
  expect(client.focus).toHaveBeenCalledTimes(1);
  expect(client.navigate).not.toHaveBeenCalled();
  expect(worker.openWindow).toHaveBeenCalledWith('https://pulsemobile.app/#app');
});
