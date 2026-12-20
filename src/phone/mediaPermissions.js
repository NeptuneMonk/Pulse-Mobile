/**
 * Camera and microphone permission handling.
 *
 * Every getUserMedia call goes through this file so a later Capacitor wrapper
 * can replace the prompts in one place.
 *
 * Cthulhu's ActiveCall awaited getUserMedia and only then created an SDP
 * offer or answer. A denial set a permission screen and returned before any
 * RING or ANSW broadcast. The walkie page also pre-requested the microphone
 * and stopped the tracks immediately. requestCallMedia and preflightMicrophone
 * keep that order.
 *
 * Video calls ask for the microphone first. If the camera is denied, dismissed,
 * missing, or busy, the microphone stream is kept and the call continues as
 * audio. The offer is still built only after the microphone promise settles.
 */

import { CALL_VIDEO_CONSTRAINTS } from './videoCap';

export function mediaDevicesAvailable() {
  return typeof navigator !== 'undefined'
    && typeof navigator.mediaDevices !== 'undefined'
    && typeof navigator.mediaDevices.getUserMedia === 'function';
}

async function permissionQuery(name) {
  try {
    if (!navigator.permissions?.query) return null;
    const status = await navigator.permissions.query({ name });
    return status?.state || null;
  } catch {
    return null;
  }
}

function mediaError(code, kind, message, cause) {
  const error = new Error(message);
  error.name = code === 'denied' || code === 'dismissed' ? 'NotAllowedError' : (cause?.name || 'MediaError');
  error.code = code;
  error.kind = kind;
  if (cause) error.cause = cause;
  return error;
}

/** denied | dismissed | not-found | in-use | unsupported | failed */
export function classifyMediaError(err, { video = false } = {}) {
  if (err && err.code && err.kind) return err;
  const name = err?.name || '';
  const message = err?.message || '';
  const kind = video ? 'camera' : 'mic';
  if (name === 'NotSupportedError' || !mediaDevicesAvailable()) {
    return mediaError('unsupported', kind, 'This device cannot open a microphone or camera', err);
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return mediaError('not-found', kind, video ? 'No camera was found' : 'No microphone was found', err);
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || /in use|Device busy|Could not start/i.test(message)) {
    return mediaError('in-use', kind, video ? 'The camera is in use by another app' : 'The microphone is in use by another app', err);
  }
  if (name === 'AbortError' || /dismiss/i.test(message)) {
    return mediaError('dismissed', kind, 'The permission prompt was closed before a choice was made', err);
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError' || /Permission denied/i.test(message)) {
    return mediaError('denied', kind, video ? 'Camera access was denied' : 'Microphone access was denied', err);
  }
  return mediaError('failed', kind, message || 'Could not open the microphone or camera', err);
}

export function permissionMessage(error) {
  if (!error) return 'Could not open the microphone or camera.';
  switch (error.code) {
    case 'denied':
      return error.kind === 'camera'
        ? 'Camera access was denied. Allow the camera in the browser or system settings, then retry. Closing the prompt counts as a denial.'
        : 'Microphone access was denied. Allow the microphone in the browser or system settings, then retry. Closing the prompt counts as a denial.';
    case 'dismissed':
      return 'The permission prompt was closed before you chose. Retry and tap Allow.';
    case 'not-found':
      return error.kind === 'camera' ? 'No camera was found on this device.' : 'No microphone was found on this device.';
    case 'in-use':
      return error.kind === 'camera'
        ? 'The camera is busy in another app. Close that app and retry.'
        : 'The microphone is busy in another app. Close that app and retry.';
    case 'unsupported':
      return 'This browser cannot open a microphone or camera.';
    default:
      return error.message || 'Could not open the microphone or camera.';
  }
}

export function permissionHint(error) {
  return permissionMessage(error);
}

/**
 * Does not resolve until the user decides or the device fails.
 * onWaiting runs first so the UI can say it is waiting.
 */
export async function requestUserMedia({
  audio = true,
  video = false,
  facingMode = 'user',
  videoConstraints = null,
  onWaiting,
} = {}) {
  if (!audio && !video) throw mediaError('failed', 'mic', 'Nothing was requested');
  if (!mediaDevicesAvailable()) {
    throw mediaError('unsupported', video ? 'camera' : 'mic', 'This device cannot open a microphone or camera');
  }
  if (typeof onWaiting === 'function') onWaiting({ audio: !!audio, video: !!video });
  const constraints = {};
  if (audio) constraints.audio = { echoCancellation: true, noiseSuppression: true };
  if (video) {
    constraints.video = videoConstraints || { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } };
  }
  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    let classified = classifyMediaError(err, { video: !!video && !audio });
    if (classified.code === 'denied') {
      const queried = await permissionQuery(video && !audio ? 'camera' : 'microphone');
      if (queried === 'prompt') {
        classified = mediaError('dismissed', classified.kind, 'The permission prompt was closed before a choice was made', err);
      }
    }
    throw classified;
  }
}

function liveTracks(stream, kind) {
  if (!stream || typeof stream.getTracks !== 'function') return [];
  return stream.getTracks().filter((track) => track.kind === kind && track.readyState !== 'ended');
}

function combineTracks(audioTracks, videoTracks) {
  if (typeof MediaStream === 'function') {
    return new MediaStream([...(audioTracks || []), ...(videoTracks || [])]);
  }
  return {
    getTracks: () => [...(audioTracks || []), ...(videoTracks || [])],
    getAudioTracks: () => [...(audioTracks || [])],
    getVideoTracks: () => [...(videoTracks || [])],
  };
}

/**
 * Reuse a live call stream when glare yields an outbound attempt.
 * Audio tracks stay running. Video follows `video`: keep, acquire, or stop.
 */
export async function reuseCallMedia(existingStream, { video = false, onWaiting } = {}) {
  const audioTracks = liveTracks(existingStream, 'audio');
  if (!audioTracks.length) return requestCallMedia({ video, onWaiting });

  const videoTracks = liveTracks(existingStream, 'video');
  if (!video) {
    videoTracks.forEach((track) => {
      try { track.stop(); } catch { /* already stopped */ }
    });
    const stream = existingStream.getVideoTracks?.().length
      ? combineTracks(audioTracks, [])
      : existingStream;
    return { stream, video: false, fellBack: false, cameraError: null };
  }
  if (videoTracks.length) {
    return { stream: existingStream, video: true, fellBack: false, cameraError: null };
  }
  if (typeof onWaiting === 'function') onWaiting({ step: 'camera' });
  try {
    const cameraStream = await requestUserMedia({
      audio: false,
      video: true,
      facingMode: 'user',
      videoConstraints: CALL_VIDEO_CONSTRAINTS,
    });
    return {
      stream: combineTracks(audioTracks, cameraStream.getVideoTracks()),
      video: true,
      fellBack: false,
      cameraError: null,
    };
  } catch (err) {
    const cameraError = err?.code ? err : classifyMediaError(err, { video: true });
    if (['denied', 'dismissed', 'not-found', 'in-use'].includes(cameraError.code)) {
      return {
        stream: combineTracks(audioTracks, []),
        video: false,
        fellBack: true,
        cameraError,
      };
    }
    throw cameraError;
  }
}

export async function requestCallMedia({ video = false, onWaiting, existingStream = null } = {}) {
  if (existingStream) return reuseCallMedia(existingStream, { video, onWaiting });
  if (typeof onWaiting === 'function') onWaiting({ step: 'microphone' });
  const audioStream = await requestUserMedia({ audio: true, video: false });
  if (!video) return { stream: audioStream, video: false, fellBack: false, cameraError: null };
  if (typeof onWaiting === 'function') onWaiting({ step: 'camera' });
  try {
    const cameraStream = await requestUserMedia({
      audio: false,
      video: true,
      facingMode: 'user',
      videoConstraints: CALL_VIDEO_CONSTRAINTS,
    });
    const stream = new MediaStream([
      ...audioStream.getAudioTracks(),
      ...cameraStream.getVideoTracks(),
    ]);
    return { stream, video: true, fellBack: false, cameraError: null };
  } catch (err) {
    const cameraError = err?.code ? err : classifyMediaError(err, { video: true });
    if (['denied', 'dismissed', 'not-found', 'in-use'].includes(cameraError.code)) {
      return { stream: audioStream, video: false, fellBack: true, cameraError };
    }
    stopMediaStream(audioStream);
    throw cameraError;
  }
}

export async function preflightMicrophone(onWaiting) {
  const stream = await requestUserMedia({ audio: true, video: false, onWaiting });
  stopMediaStream(stream);
  return true;
}

export function stopMediaStream(stream) {
  if (!stream || typeof stream.getTracks !== 'function') return;
  stream.getTracks().forEach((track) => {
    try { track.stop(); } catch { /* already stopped */ }
  });
}
