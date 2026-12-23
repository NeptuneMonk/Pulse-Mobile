import {
  PUSH_RELAY_URL,
  RING_PUSH_STORAGE_KEY,
  VAPID_PUBLIC_KEY_FALLBACK,
  base64urlToUint8Array,
  disableRingPush,
  beginRingPushPermissionRequest,
  enableRingPush,
  getPushPermission,
  isPushSupported,
  isRingPushEnabled,
  needsIosHomeScreenInstall,
  refreshRingPushIfEnabled,
  sendTestRingPush,
} from './ringPush';

const ADDRESS = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/pulse-test-endpoint';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function makeSubscription(endpoint = ENDPOINT) {
  return {
    endpoint,
    keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    toJSON() {
      return {
        endpoint: this.endpoint,
        keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
      };
    },
    unsubscribe: jest.fn(async () => true),
  };
}

function installPushMocks({
  permission = 'default',
  requestResult = 'granted',
  existingSubscription = null,
  userAgent = 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0.0.0',
  standalone = false,
} = {}) {
  const subscription = existingSubscription;
  const created = makeSubscription();
  const pushManager = {
    getSubscription: jest.fn(async () => subscription),
    subscribe: jest.fn(async () => created),
  };
  const registration = { pushManager };
  const serviceWorker = {
    register: jest.fn(async () => registration),
    getRegistration: jest.fn(async () => registration),
    ready: Promise.resolve(registration),
  };

  Object.defineProperty(window.navigator, 'serviceWorker', {
    configurable: true,
    value: serviceWorker,
  });
  Object.defineProperty(window.navigator, 'userAgent', {
    configurable: true,
    get: () => userAgent,
  });
  Object.defineProperty(window.navigator, 'standalone', {
    configurable: true,
    value: standalone,
  });
  Object.defineProperty(window.navigator, 'platform', {
    configurable: true,
    get: () => 'Linux armv8l',
  });
  Object.defineProperty(window.navigator, 'maxTouchPoints', {
    configurable: true,
    get: () => 1,
  });

  window.PushManager = function PushManager() {};
  window.Notification = {
    permission,
    requestPermission: jest.fn(async () => {
      window.Notification.permission = requestResult;
      return requestResult;
    }),
  };

  window.matchMedia = (query) => ({
    matches: standalone && String(query).includes('standalone'),
    media: query,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });

  return { serviceWorker, pushManager, registration, created, subscription };
}

beforeEach(() => {
  localStorage.clear();
  global.fetch = jest.fn();
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('base64urlToUint8Array decodes the verified VAPID public key', () => {
  const bytes = base64urlToUint8Array(VAPID_PUBLIC_KEY_FALLBACK);
  expect(bytes).toBeInstanceOf(Uint8Array);
  expect(bytes.length).toBe(65);
  expect(bytes[0]).toBe(0x04);
});

test('base64urlToUint8Array rejects empty input', () => {
  expect(() => base64urlToUint8Array('')).toThrow(/Invalid base64url/);
});

test('isPushSupported is false without serviceWorker, PushManager, or Notification', () => {
  const originalSw = window.navigator.serviceWorker;
  const originalPush = window.PushManager;
  const originalNote = window.Notification;
  try {
    delete window.navigator.serviceWorker;
  } catch {
    Object.defineProperty(window.navigator, 'serviceWorker', { configurable: true, value: undefined });
  }
  delete window.PushManager;
  delete window.Notification;
  expect(isPushSupported()).toBe(false);
  if (originalSw) {
    Object.defineProperty(window.navigator, 'serviceWorker', { configurable: true, value: originalSw });
  }
  if (originalPush) window.PushManager = originalPush;
  if (originalNote) window.Notification = originalNote;
});

test('isPushSupported is true when the browser exposes push APIs', () => {
  installPushMocks();
  expect(isPushSupported()).toBe(true);
  expect(getPushPermission()).toBe('default');
});

test('needsIosHomeScreenInstall is true for iPhone Safari outside a Home Screen PWA', () => {
  installPushMocks({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
    standalone: false,
  });
  expect(needsIosHomeScreenInstall()).toBe(true);
});

test('needsIosHomeScreenInstall is false for an installed iPhone Home Screen app', () => {
  installPushMocks({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
    standalone: true,
  });
  expect(needsIosHomeScreenInstall()).toBe(false);
});

test('enableRingPush registers the worker, subscribes, and posts the address', async () => {
  const mocks = installPushMocks();
  global.fetch
    .mockResolvedValueOnce(jsonResponse({ publicKey: VAPID_PUBLIC_KEY_FALLBACK }))
    .mockResolvedValueOnce(jsonResponse({ ok: true }));

  const result = await enableRingPush(ADDRESS);

  expect(result.ok).toBe(true);
  expect(mocks.serviceWorker.register).toHaveBeenCalledWith('/sw.js');
  expect(window.Notification.requestPermission).toHaveBeenCalled();
  expect(mocks.pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({
    userVisibleOnly: true,
  }));
  const subscribeCall = global.fetch.mock.calls.find(([url]) => String(url).endsWith('/subscribe'));
  expect(subscribeCall[0]).toBe(`${PUSH_RELAY_URL}/subscribe`);
  expect(JSON.parse(subscribeCall[1].body)).toEqual({
    address: ADDRESS,
    subscription: {
      endpoint: ENDPOINT,
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    },
  });
  expect(isRingPushEnabled()).toBe(true);
  expect(JSON.parse(localStorage.getItem(RING_PUSH_STORAGE_KEY)).address).toBe(ADDRESS);
});

test('enableRingPush falls back to the baked-in VAPID key when the relay fetch fails', async () => {
  const mocks = installPushMocks();
  global.fetch
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(jsonResponse({ ok: true }));

  await enableRingPush(ADDRESS);

  const subscribeArg = mocks.pushManager.subscribe.mock.calls[0][0];
  expect(subscribeArg.applicationServerKey).toBeInstanceOf(Uint8Array);
  expect(subscribeArg.applicationServerKey.length).toBe(65);
});

test('enableRingPush refuses iPhone Safari until the app is on the Home Screen', async () => {
  installPushMocks({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
    standalone: false,
  });
  await expect(enableRingPush(ADDRESS)).rejects.toThrow(/Home Screen/);
  expect(window.Notification.requestPermission).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('beginRingPushPermissionRequest invokes requestPermission before returning when permission is default', async () => {
  installPushMocks({ permission: 'default', requestResult: 'granted' });
  const pending = beginRingPushPermissionRequest();
  expect(window.Notification.requestPermission).toHaveBeenCalledTimes(1);
  await expect(pending).resolves.toBe('granted');
});

test('beginRingPushPermissionRequest does not re-prompt when permission is already granted', async () => {
  installPushMocks({ permission: 'granted' });
  await expect(beginRingPushPermissionRequest()).resolves.toBe('granted');
  expect(window.Notification.requestPermission).not.toHaveBeenCalled();
});

test('enableRingPush requests notification permission before registering the worker or fetching', async () => {
  const order = [];
  const mocks = installPushMocks({ permission: 'default', requestResult: 'granted' });
  window.Notification.requestPermission = jest.fn(async () => {
    order.push('permission');
    window.Notification.permission = 'granted';
    return 'granted';
  });
  mocks.serviceWorker.register = jest.fn(async () => {
    order.push('register');
    return mocks.registration;
  });
  Object.defineProperty(window.navigator, 'serviceWorker', {
    configurable: true,
    value: mocks.serviceWorker,
  });
  global.fetch = jest.fn(async (url) => {
    order.push(`fetch:${String(url)}`);
    if (String(url).endsWith('/vapid-public-key')) {
      return jsonResponse({ publicKey: VAPID_PUBLIC_KEY_FALLBACK });
    }
    return jsonResponse({ ok: true });
  });

  await enableRingPush(ADDRESS);

  expect(order[0]).toBe('permission');
  expect(order.indexOf('permission')).toBeLessThan(order.indexOf('register'));
  expect(order.findIndex((step) => step.startsWith('fetch:'))).toBeGreaterThan(order.indexOf('permission'));
});

test('enableRingPush waits for a tap-started permission promise before service worker work', async () => {
  const mocks = installPushMocks({ permission: 'default', requestResult: 'granted' });
  let resolvePermission;
  const permissionPromise = new Promise((resolve) => {
    resolvePermission = resolve;
  });
  global.fetch
    .mockResolvedValueOnce(jsonResponse({ publicKey: VAPID_PUBLIC_KEY_FALLBACK }))
    .mockResolvedValueOnce(jsonResponse({ ok: true }));

  const pending = enableRingPush(ADDRESS, { permissionPromise });
  await Promise.resolve();
  expect(mocks.serviceWorker.register).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();

  window.Notification.permission = 'granted';
  resolvePermission('granted');
  await expect(pending).resolves.toEqual(expect.objectContaining({ ok: true }));
  expect(mocks.serviceWorker.register).toHaveBeenCalledWith('/sw.js');
});

test('disableRingPush unsubscribes on the relay and in the browser', async () => {
  const existing = makeSubscription();
  installPushMocks({ permission: 'granted', existingSubscription: existing });
  localStorage.setItem(RING_PUSH_STORAGE_KEY, JSON.stringify({
    enabled: true,
    address: ADDRESS,
    endpoint: ENDPOINT,
  }));
  global.fetch.mockResolvedValueOnce(jsonResponse({ ok: true }));

  await disableRingPush();

  expect(global.fetch).toHaveBeenCalledWith(
    `${PUSH_RELAY_URL}/unsubscribe`,
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ endpoint: ENDPOINT }),
    }),
  );
  expect(existing.unsubscribe).toHaveBeenCalled();
  expect(isRingPushEnabled()).toBe(false);
  expect(localStorage.getItem(RING_PUSH_STORAGE_KEY)).toBeNull();
});

test('refreshRingPushIfEnabled does nothing when the user has not opted in', async () => {
  installPushMocks({ permission: 'granted' });
  const result = await refreshRingPushIfEnabled(ADDRESS);
  expect(result.skipped).toBe(true);
  expect(global.fetch).not.toHaveBeenCalled();
  expect(window.Notification.requestPermission).not.toHaveBeenCalled();
});

test('refreshRingPushIfEnabled re-posts the current subscription for a switched wallet', async () => {
  const existing = makeSubscription();
  installPushMocks({ permission: 'granted', existingSubscription: existing });
  localStorage.setItem(RING_PUSH_STORAGE_KEY, JSON.stringify({
    enabled: true,
    address: ADDRESS,
    endpoint: ENDPOINT,
  }));
  global.fetch.mockResolvedValueOnce(jsonResponse({ ok: true }));

  const nextAddress = '1NVYv5jmr9JRF3usPZJQmJFJhbQhrPESTP';
  const result = await refreshRingPushIfEnabled(nextAddress);

  expect(result.ok).toBe(true);
  expect(window.Notification.requestPermission).not.toHaveBeenCalled();
  expect(JSON.parse(global.fetch.mock.calls[0][1].body).address).toBe(nextAddress);
  expect(JSON.parse(localStorage.getItem(RING_PUSH_STORAGE_KEY)).address).toBe(nextAddress);
});

test('sendTestRingPush posts the active subscription endpoint', async () => {
  const existing = makeSubscription();
  installPushMocks({ permission: 'granted', existingSubscription: existing });
  localStorage.setItem(RING_PUSH_STORAGE_KEY, JSON.stringify({
    enabled: true,
    address: ADDRESS,
    endpoint: ENDPOINT,
  }));
  global.fetch.mockResolvedValueOnce(jsonResponse({ ok: true, pushStatus: 201 }));

  await sendTestRingPush();

  expect(global.fetch).toHaveBeenCalledWith(
    `${PUSH_RELAY_URL}/test`,
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ endpoint: ENDPOINT }),
    }),
  );
});
