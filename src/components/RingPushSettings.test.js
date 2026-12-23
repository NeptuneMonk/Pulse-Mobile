global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RingPushSettings, { DENIED_RECOVERY_COPY } from './RingPushSettings';
import { RING_PUSH_STORAGE_KEY, VAPID_PUBLIC_KEY_FALLBACK } from '../push/ringPush';

const ADDRESS = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/pulse-test-endpoint';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function installPushMocks({ permission = 'default', requestResult = 'granted' } = {}) {
  const created = {
    endpoint: ENDPOINT,
    keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    toJSON() {
      return {
        endpoint: this.endpoint,
        keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
      };
    },
    unsubscribe: jest.fn(async () => true),
  };
  const pushManager = {
    getSubscription: jest.fn(async () => null),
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
    get: () => 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0.0.0',
  });
  Object.defineProperty(window.navigator, 'standalone', {
    configurable: true,
    value: false,
  });

  window.PushManager = function PushManager() {};
  window.Notification = {
    permission,
    requestPermission: jest.fn(async () => {
      window.Notification.permission = requestResult;
      return requestResult;
    }),
  };
  window.matchMedia = () => ({
    matches: false,
    media: '',
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });

  return { serviceWorker, pushManager };
}

function renderSettings() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(<RingPushSettings address={ADDRESS} />);
  });
  return {
    host,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  global.fetch = jest.fn();
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('denied permission shows recovery steps and a Retry button under the toggle', () => {
  installPushMocks({ permission: 'denied' });
  const view = renderSettings();
  const denied = view.host.querySelector('[data-testid="ring-push-denied"]');
  expect(denied.textContent).toBe(DENIED_RECOVERY_COPY);
  expect(view.host.querySelector('[data-testid="ring-push-retry"]').textContent).toBe('Retry');
  expect(view.host.querySelector('[data-testid="ring-push-toggle"]').disabled).toBe(true);
  view.unmount();
});

test('Retry refreshes the blocked message when notifications are still denied', () => {
  installPushMocks({ permission: 'denied' });
  const view = renderSettings();
  const denied = view.host.querySelector('[data-testid="ring-push-denied"]');
  expect(denied.getAttribute('data-retry')).toBe('0');
  act(() => {
    view.host.querySelector('[data-testid="ring-push-retry"]').click();
  });
  expect(view.host.querySelector('[data-testid="ring-push-denied"]').getAttribute('data-retry')).toBe('1');
  expect(window.Notification.requestPermission).not.toHaveBeenCalled();
  view.unmount();
});

test('Retry enables push after the user unblocks notifications', async () => {
  const mocks = installPushMocks({ permission: 'denied' });
  global.fetch
    .mockResolvedValueOnce(jsonResponse({ publicKey: VAPID_PUBLIC_KEY_FALLBACK }))
    .mockResolvedValueOnce(jsonResponse({ ok: true }));
  const view = renderSettings();

  window.Notification.permission = 'granted';
  await act(async () => {
    view.host.querySelector('[data-testid="ring-push-retry"]').click();
  });

  expect(mocks.serviceWorker.register).toHaveBeenCalledWith('/sw.js');
  expect(JSON.parse(localStorage.getItem(RING_PUSH_STORAGE_KEY)).enabled).toBe(true);
  expect(view.host.querySelector('[data-testid="ring-push-status"]').textContent).toBe('Enabled');
  view.unmount();
});

test('toggle starts the permission prompt before service worker registration', async () => {
  const order = [];
  const mocks = installPushMocks({ permission: 'default', requestResult: 'granted' });
  window.Notification.requestPermission = jest.fn(async () => {
    order.push('permission');
    window.Notification.permission = 'granted';
    return 'granted';
  });
  mocks.serviceWorker.register = jest.fn(async () => {
    order.push('register');
    return { pushManager: mocks.pushManager };
  });
  Object.defineProperty(window.navigator, 'serviceWorker', {
    configurable: true,
    value: mocks.serviceWorker,
  });
  global.fetch = jest.fn(async (url) => {
    order.push('fetch');
    if (String(url).endsWith('/vapid-public-key')) {
      return jsonResponse({ publicKey: VAPID_PUBLIC_KEY_FALLBACK });
    }
    return jsonResponse({ ok: true });
  });

  const view = renderSettings();
  await act(async () => {
    view.host.querySelector('[data-testid="ring-push-toggle"]').click();
  });

  expect(order[0]).toBe('permission');
  expect(order.indexOf('permission')).toBeLessThan(order.indexOf('register'));
  expect(order.indexOf('register')).toBeLessThan(order.indexOf('fetch'));
  view.unmount();
});
