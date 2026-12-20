/**
 * Simultaneous-call (glare) resolution.
 *
 * When two peers RING each other before either call connects, both sides
 * compare canonical hash160 bytes — not `1...` / `be1q` string order — and
 * independently agree who stays caller. The higher hash yields, abandons
 * its outbound attempt, and answers the winning RING.
 */
import { addressHash160, sameAddressKey } from './addressFormat';

/** Collect unique non-empty address strings from a RING or contact. */
export function ringPeerAddresses({ callerAddress, from, inputAddresses, contactAddress } = {}) {
  const seen = new Set();
  const out = [];
  for (const addr of [callerAddress, from, contactAddress, ...(inputAddresses || [])]) {
    if (!addr || seen.has(addr)) continue;
    seen.add(addr);
    out.push(addr);
  }
  return out;
}

/** True when any RING/contact address is the same key as `peerAddress`. */
export function addressesBelongToPeer(addresses, peerAddress) {
  if (!peerAddress) return false;
  return (addresses || []).some((addr) => sameAddressKey(addr, peerAddress));
}

/**
 * Compare two signaling identities by hash160.
 * @returns {number|null} negative if left < right, positive if left > right,
 *   0 if the same key, or null when either address cannot be parsed.
 */
export function compareCanonicalAddressKeys(left, right) {
  if (sameAddressKey(left, right)) return 0;
  const hashLeft = addressHash160(left);
  const hashRight = addressHash160(right);
  if (!hashLeft || !hashRight) return null;
  return hashLeft.compare(hashRight);
}

/**
 * Deterministic glare role for this device.
 * Higher hash160 yields. The comparison is antisymmetric: if A yields to B,
 * B keeps the caller role against A. Equal keys (self-call) do not yield.
 *
 * @returns {'yield'|'keep'|'self'|null}
 */
export function glareRole(myAddress, peerAddress) {
  const cmp = compareCanonicalAddressKeys(myAddress, peerAddress);
  if (cmp == null) return null;
  if (cmp === 0) return 'self';
  return cmp > 0 ? 'yield' : 'keep';
}

/**
 * Classify an incoming RING against the current call session.
 *
 * glareWindow is true only for an outbound call that has not connected.
 * A RING from a different peer stays busy. A RING from the dialed peer
 * yields or stays caller according to glareRole.
 */
export function decideIncomingRing({
  busy = false,
  glareWindow = false,
  myAddress,
  outboundPeerAddress,
  callerAddresses = [],
} = {}) {
  if (glareWindow) {
    if (!addressesBelongToPeer(callerAddresses, outboundPeerAddress)) {
      return { action: 'busy', reason: 'third-party' };
    }
    const role = glareRole(myAddress, outboundPeerAddress);
    if (role === 'yield') return { action: 'glare-yield', reason: 'glare', role };
    if (role === 'keep') return { action: 'glare-keep', reason: 'glare', role };
    return { action: 'glare-keep', reason: role === 'self' ? 'self-call' : 'unparsed-address', role };
  }
  if (busy) return { action: 'busy', reason: 'busy' };
  return { action: 'deliver', reason: 'idle' };
}

/**
 * How the yielding side should reuse or replace local media when answering
 * the winning RING. Audio is kept. Video follows the incoming SDP.
 */
export function glareAnswerMediaPlan({
  localHasAudio = false,
  localHasVideo = false,
  incomingVideo = false,
} = {}) {
  const wantVideo = !!incomingVideo;
  return {
    reuseAudio: !!localHasAudio,
    reuseVideo: !!(wantVideo && localHasVideo),
    acquireAudio: !localHasAudio,
    acquireVideo: !!(wantVideo && !localHasVideo),
    stopVideo: !!(!wantVideo && localHasVideo),
    answerVideo: wantVideo,
  };
}

/**
 * Drop the abandoned outbound peer connection, answer watcher, and timers.
 * Leaves `session.localStream` running so the automatic answer can reuse it.
 */
export function abandonOutboundAttempt(session) {
  if (!session || typeof session !== 'object') return session;
  session.generation = (session.generation || 0) + 1;
  for (const id of session.timers || []) clearTimeout(id);
  session.timers = [];
  if (session.noAnswerTimer) {
    clearTimeout(session.noAnswerTimer);
    session.noAnswerTimer = null;
  }
  if (session.monitor && typeof session.monitor.disconnect === 'function') {
    session.monitor.disconnect();
  }
  session.monitor = null;
  if (session.pc && typeof session.pc.close === 'function') {
    try {
      session.pc.onconnectionstatechange = null;
      session.pc.oniceconnectionstatechange = null;
      session.pc.ontrack = null;
    } catch { /* closed or fake pc */ }
    try { session.pc.close(); } catch { /* already closed */ }
  }
  session.pc = null;
  session.answerApplied = false;
  session.connecting = false;
  session.wasConnected = false;
  return session;
}
