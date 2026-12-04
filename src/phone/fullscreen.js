/**
 * Fullscreen helpers that no-op when the browser has no Fullscreen API
 * (some mobile webviews). Video calls still work without it.
 */

export function fullscreenSupported() {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement;
  return typeof el.requestFullscreen === 'function'
    || typeof el.webkitRequestFullscreen === 'function';
}

export function isFullscreen() {
  if (typeof document === 'undefined') return false;
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

export function enterFullscreen(element) {
  if (!element) return Promise.resolve(false);
  const req = element.requestFullscreen || element.webkitRequestFullscreen;
  if (typeof req !== 'function') return Promise.resolve(false);
  try {
    const result = req.call(element);
    return result && typeof result.then === 'function' ? result.then(() => true).catch(() => false) : Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
}

export function exitFullscreen() {
  if (typeof document === 'undefined') return Promise.resolve(false);
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  if (typeof exit !== 'function' || !isFullscreen()) return Promise.resolve(false);
  try {
    const result = exit.call(document);
    return result && typeof result.then === 'function' ? result.then(() => true).catch(() => false) : Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
}
