/**
 * Left-screen warning helpers for a live call.
 * A CONNECTED / completed peer must not keep a stale drop warning after
 * the tab becomes visible again.
 */

export const LEFT_SCREEN_WARNING = 'You left this screen. The call may have dropped.';

function norm(value) {
  return String(value || '').trim().toLowerCase();
}

export function connectionLooksLive({ connectionState, iceConnectionState } = {}) {
  const connection = norm(connectionState);
  const ice = norm(iceConnectionState);
  return connection === 'connected' || ice === 'connected' || ice === 'completed';
}

export function connectionLooksDropped({ connectionState, iceConnectionState } = {}) {
  const connection = norm(connectionState);
  const ice = norm(iceConnectionState);
  return connection === 'disconnected' || connection === 'failed' || connection === 'closed'
    || ice === 'disconnected' || ice === 'failed' || ice === 'closed';
}

export function callConnectionIsLive({
  callState,
  connectionState,
  iceConnectionState,
} = {}) {
  if (callState === 'ended') return false;
  if (connectionLooksLive({ connectionState, iceConnectionState })) return true;
  if (connectionLooksDropped({ connectionState, iceConnectionState })) return false;
  return callState === 'connected';
}

export function pageIsVisible(doc = typeof document === 'undefined' ? null : document) {
  if (!doc) return true;
  if (doc.visibilityState) return doc.visibilityState === 'visible';
  return !doc.hidden;
}

/**
 * @returns {{ hiddenDuringCall: boolean, showWarning: boolean }}
 */
export function nextLeftScreenWarning({
  pageVisible,
  hiddenDuringCall,
  callState,
  connectionState,
  iceConnectionState,
  currentlyShowing = false,
} = {}) {
  if (!pageVisible) {
    return {
      hiddenDuringCall: !!(hiddenDuringCall || callState === 'connected'),
      showWarning: !!currentlyShowing,
    };
  }

  const live = callConnectionIsLive({ callState, connectionState, iceConnectionState });
  if (live) {
    return { hiddenDuringCall: false, showWarning: false };
  }

  if ((hiddenDuringCall || currentlyShowing) && callState !== 'ended') {
    return { hiddenDuringCall: true, showWarning: true };
  }

  return { hiddenDuringCall: false, showWarning: false };
}
