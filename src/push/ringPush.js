/**
 * Opt-in Web Push client for background RING alerts.
 * The relay stores the public Elektron address and a browser subscription.
 * It never sees caller identity and never decrypts call data.
 */

export const PUSH_RELAY_URL = 'https://pulse-ring-push.nbobby79.workers.dev';
export const VAPID_PUBLIC_KEY_FALLBACK = 'BAI5OCIF_vdecJmjXXVniDrMQJJurvNxrcDmOua_YnO94T_VhzW-X-c8JaOPXJ2o1DVy7ecAAsSm3SpY9QF5Bn4';
export const RING_PUSH_STORAGE_KEY = 'pulse_ring_push';
export const SERVICE_WORKER_URL = '/sw.js';

function getNavigator() {
  return typeof navigator === 'undefined' ? null : navigator;
}

function getWindow() {
  return typeof window === 'undefined' ? null : window;
}

export function base64urlToUint8Array(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('Invalid base64url value');
  }
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isIosDevice(nav = getNavigator()) {
  if (!nav) return false;
  const ua = nav.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return nav.platform === 'MacIntel' && Number(nav.maxTouchPoints) > 1;
}

export function isStandaloneDisplay(win = getWindow(), nav = getNavigator()) {
  if (nav && nav.standalone === true) return true;
  if (win && typeof win.matchMedia === 'function') {
    try {
      if (win.matchMedia('(display-mode: standalone)').matches) return true;
      if (win.matchMedia('(display-mode: fullscreen)').matches) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function needsIosHomeScreenInstall() {
  return isIosDevice() && !isStandaloneDisplay();
}

export function isPushSupported() {
  const nav = getNavigator();
  const win = getWindow();
  if (!nav || !win) return false;
  return 'serviceWorker' in nav
    && 'PushManager' in win
    && 'Notification' in win;
}

export function getPushPermission() {
  const win = getWindow();
  if (!win || !('Notification' in win) || !win.Notification) return 'unsupported';
  return win.Notification.permission || 'default';
}

/**
 * Start the browser permission prompt in the same turn as the tap.
 * Mobile Chrome drops the user-activation token after any await, including
 * service worker registration and fetch.
 */
export function beginRingPushPermissionRequest() {
  const win = getWindow();
  if (!win || !win.Notification) {
    return Promise.resolve(getPushPermission());
  }
  const current = win.Notification.permission || 'default';
  if (current !== 'default' || typeof win.Notification.requestPermission !== 'function') {
    return Promise.resolve(current);
  }
  return Promise.resolve(win.Notification.requestPermission());
}

function readState() {
  try {
    const raw = JSON.parse(localStorage.getItem(RING_PUSH_STORAGE_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return { enabled: false, address: '', endpoint: '' };
    return {
      enabled: raw.enabled === true,
      address: typeof raw.address === 'string' ? raw.address : '',
      endpoint: typeof raw.endpoint === 'string' ? raw.endpoint : '',
    };
  } catch {
    return { enabled: false, address: '', endpoint: '' };
  }
}

function writeState(next) {
  localStorage.setItem(RING_PUSH_STORAGE_KEY, JSON.stringify({
    enabled: next.enabled === true,
    address: next.address || '',
    endpoint: next.endpoint || '',
  }));
}

function clearState() {
  localStorage.removeItem(RING_PUSH_STORAGE_KEY);
}

export function isRingPushEnabled() {
  return readState().enabled === true;
}

export function getRingPushState() {
  return readState();
}

function subscriptionJson(subscription) {
  if (!subscription) return null;
  if (typeof subscription.toJSON === 'function') return subscription.toJSON();
  return {
    endpoint: subscription.endpoint,
    keys: subscription.keys || {},
  };
}

async function postJson(path, body) {
  const res = await fetch(`${PUSH_RELAY_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const message = (payload && payload.error) || `Push relay request failed (${res.status})`;
    throw new Error(message);
  }
  return payload;
}

async function fetchVapidPublicKey() {
  try {
    const res = await fetch(`${PUSH_RELAY_URL}/vapid-public-key`);
    if (res.ok) {
      const body = await res.json();
      if (body && typeof body.publicKey === 'string' && body.publicKey.length > 0) {
        return body.publicKey;
      }
    }
  } catch {
    // Use the verified public key baked into the client.
  }
  return VAPID_PUBLIC_KEY_FALLBACK;
}

async function registerRingServiceWorker() {
  const nav = getNavigator();
  if (!nav || !nav.serviceWorker) {
    throw new Error('Service workers are not available in this browser');
  }
  const registration = await nav.serviceWorker.register(SERVICE_WORKER_URL);
  if (nav.serviceWorker.ready) {
    try {
      return await nav.serviceWorker.ready;
    } catch {
      return registration;
    }
  }
  return registration;
}

async function getExistingSubscription() {
  const nav = getNavigator();
  if (!nav || !nav.serviceWorker) return null;
  const registration = await nav.serviceWorker.getRegistration(SERVICE_WORKER_URL)
    || await nav.serviceWorker.getRegistration();
  if (!registration || !registration.pushManager) return null;
  return registration.pushManager.getSubscription();
}

async function subscribeBrowser(registration, vapidPublicKey) {
  const existing = await registration.pushManager.getSubscription();
  if (existing) return existing;
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64urlToUint8Array(vapidPublicKey),
  });
}

export async function enableRingPush(address, { permissionPromise } = {}) {
  if (!address || typeof address !== 'string') {
    throw new Error('A signaling address is required to enable ring notifications');
  }
  if (needsIosHomeScreenInstall()) {
    throw new Error('On iPhone, add Pulse Mobile to the Home Screen first, then enable notifications from that icon.');
  }
  if (!isPushSupported()) {
    throw new Error('This browser does not support background ring notifications');
  }
  if (getPushPermission() === 'denied') {
    throw new Error('Notifications are blocked in this browser');
  }

  // Request permission before service worker registration, ready, or fetch.
  const pendingPermission = permissionPromise || beginRingPushPermissionRequest();
  const permission = await pendingPermission;
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notifications are blocked in this browser'
      : 'Notification permission was not granted');
  }

  const registration = await registerRingServiceWorker();
  const vapidPublicKey = await fetchVapidPublicKey();
  const subscription = await subscribeBrowser(registration, vapidPublicKey);
  const json = subscriptionJson(subscription);
  if (!json || !json.endpoint) {
    throw new Error('Could not create a push subscription');
  }

  await postJson('/subscribe', { address, subscription: json });
  writeState({ enabled: true, address, endpoint: json.endpoint });
  return { ok: true, endpoint: json.endpoint };
}

export async function disableRingPush() {
  const state = readState();
  let endpoint = state.endpoint;
  let subscription = null;
  try {
    subscription = await getExistingSubscription();
    if (subscription && subscription.endpoint) endpoint = subscription.endpoint;
  } catch {
    subscription = null;
  }

  if (endpoint) {
    try {
      await postJson('/unsubscribe', { endpoint });
    } catch {
      // Local opt-out still proceeds if the relay is unreachable.
    }
  }

  if (subscription && typeof subscription.unsubscribe === 'function') {
    try {
      await subscription.unsubscribe();
    } catch {
      // Browser unsubscribe is best-effort after the relay call.
    }
  }

  clearState();
  return { ok: true };
}

export async function refreshRingPushIfEnabled(address) {
  const state = readState();
  if (!state.enabled) return { ok: true, skipped: true };
  if (!address || typeof address !== 'string') return { ok: true, skipped: true };
  if (!isPushSupported() || needsIosHomeScreenInstall()) return { ok: true, skipped: true };
  if (getPushPermission() !== 'granted') return { ok: true, skipped: true };

  try {
    const registration = await registerRingServiceWorker();
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const vapidPublicKey = await fetchVapidPublicKey();
      subscription = await subscribeBrowser(registration, vapidPublicKey);
    }
    const json = subscriptionJson(subscription);
    if (!json || !json.endpoint) return { ok: false, skipped: true };
    await postJson('/subscribe', { address, subscription: json });
    writeState({ enabled: true, address, endpoint: json.endpoint });
    return { ok: true, endpoint: json.endpoint };
  } catch {
    return { ok: false };
  }
}

export async function sendTestRingPush() {
  const state = readState();
  let endpoint = state.endpoint;
  try {
    const subscription = await getExistingSubscription();
    if (subscription && subscription.endpoint) endpoint = subscription.endpoint;
  } catch {
    // Fall back to the stored endpoint.
  }
  if (!endpoint) {
    throw new Error('Enable background ring notifications before sending a test alert');
  }
  return postJson('/test', { endpoint });
}
