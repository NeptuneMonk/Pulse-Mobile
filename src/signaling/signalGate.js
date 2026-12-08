/**
 * One txid record for the page, also stored for 30 minutes.
 * claimHandledTx checks and marks in the same synchronous turn so the
 * mempool-list path and the address-poll path cannot both deliver.
 * Each watcher (incoming, answer, answerer) has its own slot under that txid,
 * so the caller's answer watcher is not blocked by the incoming watcher.
 */

export const HANDLED_TX_TTL_MS = 30 * 60 * 1000;
const STORAGE_KEY = 'pulse_handled_signals';
const MAX_TXIDS = 300;

let memory = null;

function prune(store, now) {
  for (const txid of Object.keys(store)) {
    const entry = store[txid];
    const at = entry && typeof entry.at === 'number' ? entry.at : 0;
    if (!at || now - at > HANDLED_TX_TTL_MS) delete store[txid];
  }
}

function loadStore(now = Date.now()) {
  if (!memory) {
    let parsed = {};
    try {
      if (typeof localStorage !== 'undefined') {
        parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
      }
    } catch {
      parsed = {};
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) parsed = {};
    memory = parsed;
  }
  prune(memory, now);
  return memory;
}

function saveStore(store) {
  const ids = Object.keys(store);
  if (ids.length > MAX_TXIDS) {
    ids.sort((a, b) => (store[a]?.at || 0) - (store[b]?.at || 0));
    for (const id of ids.slice(0, ids.length - MAX_TXIDS)) delete store[id];
  }
  memory = store;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    }
  } catch { /* private mode or quota */ }
}

export function heldByWatcher(txid, watcher, now = Date.now()) {
  if (!txid) return null;
  const slot = loadStore(now)[txid]?.[watcher];
  if (!slot || typeof slot.at !== 'number') return null;
  if (now - slot.at > HANDLED_TX_TTL_MS) return null;
  return slot.path || null;
}

/**
 * @returns {{ claimed: true } | { claimed: false, firstPath: string|null }}
 */
export function claimHandledTx(txid, path, watcher, now = Date.now()) {
  if (!txid) return { claimed: false, firstPath: null };
  const store = loadStore(now);
  let entry = store[txid];
  if (!entry || typeof entry !== 'object') {
    entry = { at: now };
    store[txid] = entry;
  }
  const slot = entry[watcher];
  if (slot && typeof slot.at === 'number' && now - slot.at <= HANDLED_TX_TTL_MS) {
    return { claimed: false, firstPath: slot.path || null };
  }
  entry[watcher] = { path, at: now };
  entry.at = now;
  saveStore(store);
  return { claimed: true };
}

export function releaseHandledTx(txid, watcher) {
  if (!txid) return;
  const store = loadStore();
  const entry = store[txid];
  if (!entry || !entry[watcher]) return;
  delete entry[watcher];
  const slots = Object.keys(entry).filter((key) => key !== 'at');
  if (slots.length === 0) delete store[txid];
  saveStore(store);
}

export function isCallBusy(phase) {
  return phase === 'ringing' || phase === 'connecting' || phase === 'active';
}

/**
 * Incoming delivery: dedupe, then the busy guard.
 * phase is idle, ringing, connecting, or active.
 * A true result is the only place a test or the UI may open one alert
 * and one peer connection for this txid.
 */
export function gateIncoming(txid, path, phase, now = Date.now()) {
  const claim = claimHandledTx(txid, path, 'incoming', now);
  if (!claim.claimed) {
    return {
      deliver: false,
      reason: 'already handled',
      firstPath: claim.firstPath,
      secondPath: path,
      txid,
    };
  }
  if (isCallBusy(phase)) {
    return { deliver: false, reason: 'busy', path, txid };
  }
  return { deliver: true, path, txid };
}

/**
 * Caller answer delivery. session.answerApplied is set by the caller
 * synchronously before setRemoteDescription, and is never cleared after that.
 */
export function gateAnswer(session, txid, path, now = Date.now()) {
  const claim = claimHandledTx(txid, path, 'answer', now);
  if (!claim.claimed) {
    return {
      deliver: false,
      reason: 'already handled',
      firstPath: claim.firstPath,
      secondPath: path,
      txid,
    };
  }
  if (session?.answerApplied) {
    return { deliver: false, reason: 'answer already applied', txid, path };
  }
  return { deliver: true, txid, path };
}

export function resetHandledTxsForTests() {
  memory = null;
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
  } catch { /* ignore */ }
}

/** Drop the in-memory copy so the next claim reads localStorage, as a reload does. */
export function dropHandledMemoryCache() {
  memory = null;
}
