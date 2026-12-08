/**
 * Caller dialer state. The dialer component stays mounted while it is hidden,
 * so an end path has to clear this explicitly or the next open shows the
 * previous "ringing" screen.
 */

export function nextCallerGeneration(generation) {
  return (generation || 0) + 1;
}

/** A delayed onCall must not fire after End Call or cancel. */
export function callerStartIsCurrent(startedGeneration, currentGeneration) {
  return startedGeneration != null && startedGeneration === currentGeneration;
}

export function clearedCallerUi() {
  return {
    calling: false,
    callState: 'idle',
    selectedContact: null,
    recipientSettings: null,
  };
}
