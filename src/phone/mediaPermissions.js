/**
 * Camera and microphone permission handling.
 *
 * Every getUserMedia call in the app goes through this module so a later
 * native wrapper (Capacitor or similar) can replace one file instead of
 * hunting through components. No desktop-only API is required: missing
 * mediaDevices is a normal error, not a crash.
 */

export function mediaDevicesAvailable() {
  return typeof navigator !== 'undefined'
    && typeof navigator.mediaDevices !== 'undefined'
    && typeof navigator.mediaDevices.getUserMedia === 'function';
}

/**
 * @param {{ video?: boolean }} options
 * @returns {Promise<MediaStream>}
 */
export async function requestUserMedia({ video = false, facingMode = 'user' } = {}) {
  if (!mediaDevicesAvailable()) {
    const error = new Error('This device cannot open a microphone or camera');
    error.name = 'NotSupportedError';
    error.code = 'unsupported';
    error.kind = video ? 'camera' : 'mic';
    throw error;
  }

  const constraints = {
    audio: { echoCancellation: true, noiseSuppression: true },
  };
  if (video) {
      constraints.video = {
        facingMode,
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };
  }

  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    const name = err?.name || '';
    const denied = name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError';
    const notFound = name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError';
    const error = new Error(denied
      ? 'Permission denied'
      : notFound
        ? (video ? 'No camera was found' : 'No microphone was found')
        : (err?.message || 'Could not open media devices'));
    error.name = denied ? 'NotAllowedError' : (name || 'MediaError');
    error.code = denied ? 'denied' : notFound ? 'not-found' : 'failed';
    error.kind = video ? 'camera' : 'mic';
    error.cause = err;
    throw error;
  }
}

export function stopMediaStream(stream) {
  if (!stream || typeof stream.getTracks !== 'function') return;
  stream.getTracks().forEach((track) => {
    try { track.stop(); } catch { /* already stopped */ }
  });
}

export function permissionHint(error) {
  if (!error) return '';
  if (error.code === 'denied' || error.name === 'NotAllowedError') {
    return 'Allow microphone access when the browser asks. Video calls also need the camera. You can change this later in the browser or system settings.';
  }
  if (error.code === 'unsupported') {
    return 'This browser has no microphone API. A current mobile browser works. A native wrapper can supply the same call later.';
  }
  if (error.code === 'not-found') {
    return error.message;
  }
  return error.message || 'Could not open the microphone.';
}
