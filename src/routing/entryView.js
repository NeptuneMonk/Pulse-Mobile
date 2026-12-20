/**
 * Single-URL entry for GitHub Pages.
 *
 * Pages serves the CRA build at https://pulsemobile.app/ with no SPA rewrite, so
 * the landing page and the phone share that one path. Hash, query, stored
 * identity, and PWA display mode decide which view mounts.
 */

export const WIF_STORAGE_KEY = 'pulse_signaling_wif';
export const LANDING_HASHES = new Set(['about', 'features', 'how-it-works', 'get-started']);

export function hashName(hash) {
  return String(hash || '')
    .replace(/^#/, '')
    .split('?')[0]
    .trim()
    .toLowerCase();
}

/** Address from `#add=<address>`, or null when the hash is not an add link. */
export function addAddressFromHash(hash) {
  const raw = String(hash || '').replace(/^#/, '').trim();
  const match = raw.match(/^add=([^&]+)/i);
  if (!match) return null;
  let value = match[1];
  try { value = decodeURIComponent(value); } catch { /* keep raw */ }
  const address = String(value || '').trim();
  return address || null;
}

export function hasRelayQuery(search) {
  try {
    return new URLSearchParams(search || '').has('relay');
  } catch {
    return /(?:^|[?&])relay=/.test(String(search || ''));
  }
}

export function isStandaloneDisplay(win) {
  if (!win) return false;
  try {
    if (win.matchMedia && win.matchMedia('(display-mode: standalone)').matches) return true;
  } catch {
    /* matchMedia can throw in odd environments */
  }
  return Boolean(win.navigator && win.navigator.standalone);
}

export function hasStoredWif(storage) {
  try {
    return Boolean(storage && storage.getItem(WIF_STORAGE_KEY));
  } catch {
    return false;
  }
}

/**
 * Show the phone app when the visitor is a returning user, opened the PWA,
 * followed an #app, #add=, or ?relay= link, or already has a signaling key.
 * #about always shows the landing page so returning users can read it again.
 */
export function shouldShowPhoneApp({
  hash = '',
  search = '',
  storage = null,
  standalone = false,
} = {}) {
  const name = hashName(hash);
  if (LANDING_HASHES.has(name)) return false;
  if (name === 'app') return true;
  if (addAddressFromHash(hash)) return true;
  if (hasRelayQuery(search)) return true;
  if (standalone) return true;
  if (hasStoredWif(storage)) return true;
  return false;
}

export function readEntryView(win = typeof window === 'undefined' ? null : window) {
  if (!win) {
    return { showApp: false, hash: '', search: '' };
  }
  let storage = null;
  try {
    storage = win.localStorage;
  } catch {
    storage = null;
  }
  const hash = win.location ? win.location.hash : '';
  const search = win.location ? win.location.search : '';
  return {
    showApp: shouldShowPhoneApp({
      hash,
      search,
      storage,
      standalone: isStandaloneDisplay(win),
    }),
    hash,
    search,
  };
}
