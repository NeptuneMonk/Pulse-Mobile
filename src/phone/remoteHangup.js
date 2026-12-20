/**
 * Detect a remote hangup after a Pulse call is already connected.
 *
 * Local hangup only stops tracks and closes the RTCPeerConnection. There is
 * no in-band bye: an RTCDataChannel would add an m=application section that
 * today's compressSDP drops, and older peers would strip from the answer.
 *
 * After connect, mobile browsers often report iceConnectionState
 * "disconnected" when the other side calls pc.close(), and they may never
 * reach "failed" or "closed". This watch ends the call immediately on
 * failed/closed, and on disconnected only after a short grace window so a
 * 1–2s cellular blip that returns to connected/completed keeps the call.
 *
 * Setup failures stay with the existing ICE timeout path. Mute and camera
 * toggle only flip track.enabled, so a live remote track is not a hangup.
 * A stopped remote audio track after connect is treated as hangup.
 */

export const REMOTE_DISCONNECT_GRACE_MS = 3000;

export function isPeerLive(ice, connection) {
  if (ice === 'disconnected' || connection === 'disconnected') return false;
  return connection === 'connected' || ice === 'connected' || ice === 'completed';
}

export function isPeerTerminal(ice, connection) {
  return ice === 'failed' || ice === 'closed' || connection === 'failed' || connection === 'closed';
}

export function isPeerDisconnected(ice, connection) {
  return ice === 'disconnected' || connection === 'disconnected';
}

export function remoteAudioEnded(tracks) {
  return (tracks || []).some((track) => track && track.kind === 'audio' && track.readyState === 'ended');
}

export function createRemoteHangupWatch({
  onHangup,
  graceMs = REMOTE_DISCONNECT_GRACE_MS,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  let disposed = false;
  let fired = false;
  let wasConnected = false;
  let graceTimer = null;

  const clearGrace = () => {
    if (graceTimer == null) return;
    clearTimeoutFn(graceTimer);
    graceTimer = null;
  };

  const fire = (reason) => {
    if (disposed || fired) return;
    fired = true;
    clearGrace();
    if (typeof onHangup === 'function') onHangup(reason);
  };

  const consider = (snapshot = {}) => {
    if (disposed || fired) return;
    const ice = snapshot.ice || '';
    const connection = snapshot.connection || '';
    const tracks = snapshot.tracks || [];

    if (isPeerLive(ice, connection)) wasConnected = true;
    if (!wasConnected) return;

    if (isPeerTerminal(ice, connection)) {
      fire('remote-hangup');
      return;
    }

    if (remoteAudioEnded(tracks) || snapshot.audioEnded) {
      fire('remote-hangup');
      return;
    }

    if (isPeerDisconnected(ice, connection)) {
      if (graceTimer != null) return;
      graceTimer = setTimeoutFn(() => {
        graceTimer = null;
        fire('remote-disconnected');
      }, graceMs);
      return;
    }

    if (isPeerLive(ice, connection)) clearGrace();
  };

  const dispose = () => {
    disposed = true;
    clearGrace();
  };

  return {
    consider,
    dispose,
    didFire: () => fired,
    isConnected: () => wasConnected,
  };
}

/**
 * Bind the watch to a live RTCPeerConnection. observeTrack should be called
 * for every remote track. considerNow re-reads the current peer states.
 */
export function attachRemoteHangupWatch(pc, options = {}) {
  const watch = createRemoteHangupWatch(options);
  const tracks = [];

  const snapshot = () => ({
    ice: pc?.iceConnectionState || '',
    connection: pc?.connectionState || '',
    tracks,
  });

  const considerNow = () => watch.consider(snapshot());

  const onPeerState = () => considerNow();
  if (pc && typeof pc.addEventListener === 'function') {
    pc.addEventListener('connectionstatechange', onPeerState);
    pc.addEventListener('iceconnectionstatechange', onPeerState);
  }

  const observeTrack = (track) => {
    if (!track || tracks.includes(track)) return;
    tracks.push(track);
    if (typeof track.addEventListener === 'function') {
      track.addEventListener('ended', considerNow);
    } else {
      track.onended = considerNow;
    }
    considerNow();
  };

  const dispose = () => {
    watch.dispose();
    if (pc && typeof pc.removeEventListener === 'function') {
      pc.removeEventListener('connectionstatechange', onPeerState);
      pc.removeEventListener('iceconnectionstatechange', onPeerState);
    }
    for (const track of tracks) {
      if (typeof track.removeEventListener === 'function') {
        track.removeEventListener('ended', considerNow);
      } else if (track.onended === considerNow) {
        track.onended = null;
      }
    }
  };

  considerNow();
  return { observeTrack, considerNow, dispose, watch };
}
