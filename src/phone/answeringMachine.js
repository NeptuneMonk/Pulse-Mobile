/**
 * Answering-machine outbound audio, live screening, and callee UI copy.
 * Greeting playback is routed into a MediaStreamDestination and that track
 * is attached to the WebRTC sender BEFORE the clip starts, so the caller
 * hears the greeting. speechSynthesis is not used: it does not reliably
 * feed a MediaStreamDestination on mobile browsers.
 */

export const DEFAULT_GREETING_PATH = '/default-greeting.wav';
export const GREETING_BEEP_HZ = 1000;
export const GREETING_BEEP_MS = 400;
export const AM_PHASE_CONNECTING = 'connecting';
export const AM_PHASE_GREETING = 'greeting';
export const AM_PHASE_RECORDING = 'recording';

export function defaultGreetingUrl(publicUrl = '') {
  const base = String(publicUrl || '').replace(/\/$/, '');
  return `${base}${DEFAULT_GREETING_PATH}`;
}

export function getAudioContextConstructor(globalObj = typeof window !== 'undefined' ? window : globalThis) {
  if (!globalObj) return null;
  return globalObj.AudioContext || globalObj.webkitAudioContext || null;
}

export function createAnswerAudioContext(globalObj = typeof window !== 'undefined' ? window : globalThis) {
  const Ctor = getAudioContextConstructor(globalObj);
  if (!Ctor) throw new Error('AudioContext unavailable');
  return new Ctor();
}

export async function resumeAudioContext(ctx) {
  if (!ctx) return false;
  if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
    try {
      await ctx.resume();
    } catch {
      /* Mobile browsers may keep the context suspended until a gesture. */
    }
  }
  return ctx.state === 'running';
}

export async function closeAudioContext(ctx) {
  if (!ctx || ctx.state === 'closed' || typeof ctx.close !== 'function') return;
  try {
    await ctx.close();
  } catch {
    /* already closed */
  }
}

export function findAudioSender(pc) {
  if (!pc || typeof pc.getSenders !== 'function') return null;
  const senders = pc.getSenders() || [];
  return senders.find((sender) => sender.track && sender.track.kind === 'audio')
    || senders.find((sender) => !sender.track)
    || null;
}

export async function replaceOutboundAudioTrack(pc, outTrack) {
  const sender = findAudioSender(pc);
  if (!sender || !outTrack || typeof sender.replaceTrack !== 'function') {
    return { replaced: false, sender: sender || null };
  }
  await sender.replaceTrack(outTrack);
  return { replaced: true, sender };
}

export function silenceLocalMic(localStream) {
  if (!localStream || typeof localStream.getAudioTracks !== 'function') return 0;
  let count = 0;
  localStream.getAudioTracks().forEach((track) => {
    track.enabled = false;
    count += 1;
  });
  return count;
}

export function applyLiveScreeningMute({
  remoteAudio = null,
  remoteVideo = null,
  liveScreening = false,
  screeningAudible = true,
} = {}) {
  const hearCaller = liveScreening === true && screeningAudible !== false;
  if (remoteAudio) {
    remoteAudio.muted = !hearCaller;
    if (typeof remoteAudio.volume === 'number') remoteAudio.volume = hearCaller ? 1 : 0;
  }
  if (remoteVideo) {
    remoteVideo.muted = !hearCaller;
  }
  return { muted: !hearCaller, hearCaller };
}

export function remainingSeconds(elapsed, maxSeconds) {
  const max = Number(maxSeconds) > 0 ? Number(maxSeconds) : 15;
  const used = Math.max(0, Number(elapsed) || 0);
  return Math.max(0, max - used);
}

export function answeringMachineCopy({
  callState,
  phase,
  liveScreening = false,
  screeningAudible = false,
} = {}) {
  const screeningLabel = !liveScreening
    ? 'Live screening off'
    : (screeningAudible ? 'Live screening on' : 'Live screening muted');

  if (callState === 'ended') {
    return {
      badge: 'ANSWERING MACHINE',
      title: 'Voicemail ended',
      detail: 'The recording stays on this device.',
      screeningLabel,
    };
  }
  if (phase === AM_PHASE_GREETING) {
    return {
      badge: 'ANSWERING MACHINE',
      title: 'Playing greeting...',
      detail: 'The caller is hearing the greeting, then a tone.',
      screeningLabel,
    };
  }
  if (phase === AM_PHASE_RECORDING) {
    return {
      badge: 'ANSWERING MACHINE',
      title: 'Caller leaving a voicemail...',
      detail: screeningLabel,
      screeningLabel,
    };
  }
  return {
    badge: 'ANSWERING MACHINE',
    title: 'Connecting',
    detail: 'Answering with the answering machine.',
    screeningLabel,
  };
}

async function fetchBytes(url, fetchImpl) {
  const res = await fetchImpl(url);
  if (!res || res.ok === false) {
    throw new Error(`greeting fetch failed: ${res && res.status}`);
  }
  return res.arrayBuffer();
}

export function decodeGreetingBuffer(ctx, bytes) {
  if (!ctx || !bytes || typeof ctx.decodeAudioData !== 'function') {
    return Promise.reject(new Error('decodeAudioData unavailable'));
  }
  const copy = typeof bytes.slice === 'function' ? bytes.slice(0) : bytes;
  return new Promise((resolve, reject) => {
    let settled = false;
    const ok = (buffer) => {
      if (settled) return;
      settled = true;
      resolve(buffer);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err || new Error('decodeAudioData failed'));
    };
    try {
      const ret = ctx.decodeAudioData(copy, ok, fail);
      if (ret && typeof ret.then === 'function') ret.then(ok, fail);
    } catch (err) {
      fail(err);
    }
  });
}

export function playBufferOnDestination(ctx, dest, buffer) {
  return new Promise((resolve, reject) => {
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(dest);
      source.onended = () => resolve();
      source.start();
    } catch (err) {
      reject(err);
    }
  });
}

export function playBeepOnDestination(ctx, dest, {
  frequency = GREETING_BEEP_HZ,
  durationMs = GREETING_BEEP_MS,
  gainValue = 0.12,
} = {}) {
  return new Promise((resolve) => {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = frequency;
      gain.gain.value = gainValue;
      osc.connect(gain);
      gain.connect(dest);
      osc.start();
      const stopAt = (ctx.currentTime || 0) + durationMs / 1000;
      try { osc.stop(stopAt); } catch { /* already stopped */ }
      osc.onended = () => resolve();
      setTimeout(resolve, durationMs + 40);
    } catch {
      resolve();
    }
  });
}

async function playHtmlAudioOnDestination(ctx, dest, url) {
  if (typeof Audio === 'undefined' || typeof ctx.createMediaElementSource !== 'function') {
    throw new Error('HTML audio routing unavailable');
  }
  const audio = new Audio(url);
  const source = ctx.createMediaElementSource(audio);
  source.connect(dest);
  await audio.play();
  await new Promise((resolve) => {
    audio.onended = resolve;
    audio.onerror = resolve;
  });
}

async function playGreetingClip({
  ctx,
  dest,
  greetingUrl,
  fallbackGreetingUrl,
  fetchImpl,
  log,
}) {
  const urls = [greetingUrl, fallbackGreetingUrl].filter(Boolean);
  for (const url of urls) {
    try {
      if (!fetchImpl) throw new Error('fetch unavailable');
      const bytes = await fetchBytes(url, fetchImpl);
      const buffer = await decodeGreetingBuffer(ctx, bytes);
      if (!buffer) throw new Error('decode failed');
      await playBufferOnDestination(ctx, dest, buffer);
      return { played: true, url, via: 'buffer' };
    } catch (err) {
      log('WARN', `ANSWERING MACHINE GREETING CLIP FAILED: ${err.message}`);
      try {
        await playHtmlAudioOnDestination(ctx, dest, url);
        return { played: true, url, via: 'element' };
      } catch (fallbackErr) {
        log('WARN', `ANSWERING MACHINE GREETING ELEMENT FAILED: ${fallbackErr.message}`);
      }
    }
  }
  await playBeepOnDestination(ctx, dest, { frequency: 880, durationMs: 250, gainValue: 0.08 });
  return { played: false, url: null, via: 'tone' };
}

/**
 * Attach the greeting destination to the outbound WebRTC track FIRST,
 * then play the greeting and beep into that destination.
 *
 * `playGreeting` / `playBeep` may be injected by tests to assert order
 * without a real AudioContext.
 */
export async function playOutboundGreeting({
  pc,
  ctx,
  dest,
  greetingUrl = null,
  fallbackGreetingUrl = defaultGreetingUrl(
    typeof process !== 'undefined' && process.env ? process.env.PUBLIC_URL : '',
  ),
  fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null,
  isCancelled = () => false,
  playGreeting = null,
  playBeep = null,
  log = () => {},
} = {}) {
  const order = [];
  await resumeAudioContext(ctx);
  if (isCancelled()) return { order, replaced: false };

  const track = dest?.stream && typeof dest.stream.getAudioTracks === 'function'
    ? dest.stream.getAudioTracks()[0]
    : null;
  const replaced = await replaceOutboundAudioTrack(pc, track);
  order.push('replaceTrack');
  if (!replaced.replaced) log('WARN', 'ANSWERING MACHINE: NO AUDIO SENDER TO REPLACE');
  if (isCancelled()) return { order, replaced: replaced.replaced };

  const playClip = playGreeting || (() => playGreetingClip({
    ctx,
    dest,
    greetingUrl,
    fallbackGreetingUrl,
    fetchImpl,
    log,
  }));
  await playClip();
  order.push('playGreeting');
  if (isCancelled()) return { order, replaced: replaced.replaced };

  const beep = playBeep || (() => playBeepOnDestination(ctx, dest));
  await beep();
  order.push('playBeep');
  return { order, replaced: replaced.replaced, sender: replaced.sender };
}

export async function waitForRemoteStream(getStream, {
  timeoutMs = 4000,
  intervalMs = 50,
  isCancelled = () => false,
} = {}) {
  const started = Date.now();
  while (!isCancelled() && Date.now() - started < timeoutMs) {
    const stream = typeof getStream === 'function' ? getStream() : null;
    if (stream) return stream;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return typeof getStream === 'function' ? (getStream() || null) : null;
}
