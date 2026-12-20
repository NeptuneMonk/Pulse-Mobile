/**
 * Best-effort Elektron tip height for prune-age tracking.
 * Cached briefly in memory. Offline or unreachable explorers return the
 * last cached height, or null so callers can fall back to timestamps.
 */
import { getMempoolApiBase } from '../config/chain';

export const TIP_HEIGHT_CACHE_MS = 60 * 1000;
export const TIP_HEIGHT_PATH = '/blocks/tip/height';

let cache = { height: null, fetchedAtMs: 0 };

export function resetTipHeightCache() {
  cache = { height: null, fetchedAtMs: 0 };
}

export function cachedTipHeight() {
  return cache.height;
}

export function tipHeightUrl() {
  return `${getMempoolApiBase()}${TIP_HEIGHT_PATH}`;
}

function parseHeight(raw) {
  const height = Number(String(raw == null ? '' : raw).trim());
  if (!Number.isFinite(height) || height <= 0) return null;
  return Math.floor(height);
}

/**
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {number} [options.nowMs]
 * @param {number} [options.ttlMs]
 * @param {number} [options.timeoutMs]
 * @returns {Promise<number|null>}
 */
export async function fetchTipHeight({
  fetchImpl,
  nowMs = Date.now(),
  ttlMs = TIP_HEIGHT_CACHE_MS,
  timeoutMs = 4000,
} = {}) {
  if (cache.height != null && nowMs - cache.fetchedAtMs < ttlMs) {
    return cache.height;
  }
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) return cache.height;
  try {
    const opts = {};
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      opts.signal = AbortSignal.timeout(timeoutMs);
    }
    const resp = await doFetch(tipHeightUrl(), opts);
    if (!resp || !resp.ok) return cache.height;
    const height = parseHeight(await resp.text());
    if (height == null) return cache.height;
    cache = { height, fetchedAtMs: nowMs };
    return height;
  } catch {
    return cache.height;
  }
}
