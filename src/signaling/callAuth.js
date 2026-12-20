/**
 * Call-signal authentication after decrypt.
 *
 * The inner signature is the signaling identity (P2PKH of the signing key).
 * The fee may be paid by the change address; that address is not the signer.
 * A unix-second salt (<<-seconds>>) is the timestamp. Salts smaller than
 * 1e9 are the old random salt. a=pulse-call:<ring txid> on an answer binds
 * it to the ring. CALL_AUTH_STRICT stays false so a cached older build is
 * accepted and logged as LEGACY_UNVERIFIED. A bad signature, a mismatched
 * signer, an expired timestamp, a replay, or an answer for a different
 * call is still rejected.
 */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '../crypto/ecies';
import { sameAddressKey } from './addressFormat';

/** Exact string match, or the same hash160 in `1...` and `be1q...` form. */
function addressesMatch(left, right) {
  if (!left || !right) return false;
  if (left === right) return true;
  return sameAddressKey(left, right);
}

export const CALL_AUTH_STRICT = false;
/** 120s. The proven cross-network answer arrived 18.7s after the ring. */
export const CALL_MAX_AGE_MS = 120 * 1000;
const TIMESTAMP_MIN = 1_000_000_000;
const SEEN_KEY = 'pulse_seen_call_payloads';

const memorySeen = new Map();

export function payloadHash(messageBytes) {
  const bytes = messageBytes instanceof Uint8Array ? messageBytes : new Uint8Array(messageBytes);
  return bytesToHex(sha256(bytes));
}

export function splitCallSalt(message) {
  const match = String(message || '').match(/<<(-?\d+)>>$/);
  if (!match) return { body: String(message || ''), salt: null };
  return { body: message.slice(0, match.index), salt: Number(match[1]) };
}

export function timestampFromSalt(salt) {
  if (salt == null || !Number.isFinite(salt)) return null;
  if (Math.abs(salt) < TIMESTAMP_MIN) return null;
  return Math.abs(salt) * 1000;
}

export function readCallId(sdp) {
  const match = String(sdp || '').match(/^a=pulse-call:(\S+)\s*$/m);
  return match ? match[1] : null;
}

export function callStamp(now = Date.now()) {
  return -Math.floor(now / 1000);
}

function seenMap() {
  try {
    if (typeof localStorage === 'undefined') return memorySeen;
    const parsed = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}');
    memorySeen.clear();
    if (parsed && typeof parsed === 'object') {
      for (const [key, at] of Object.entries(parsed)) {
        if (typeof at === 'number') memorySeen.set(key, at);
      }
    }
  } catch { /* keep memory */ }
  return memorySeen;
}

function saveSeen(map) {
  if (typeof localStorage === 'undefined') return;
  const obj = {};
  for (const [key, at] of map.entries()) obj[key] = at;
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(obj)); } catch { /* quota */ }
}

export function createSeenCalls(store = new Map()) {
  return {
    has(sender, hash, now) {
      const key = `${sender}:${hash}`;
      const at = store.get(key);
      if (typeof at !== 'number') return false;
      if (now - at > CALL_MAX_AGE_MS) {
        store.delete(key);
        return false;
      }
      return true;
    },
    add(sender, hash, now) {
      store.set(`${sender}:${hash}`, now);
    },
  };
}

export function persistedSeenCalls() {
  const store = seenMap();
  const seen = createSeenCalls(store);
  return {
    has(sender, hash, now) {
      return seen.has(sender, hash, now);
    },
    add(sender, hash, now) {
      seen.add(sender, hash, now);
      saveSeen(store);
    },
  };
}

function reject(reason) {
  return { ok: false, legacy: false, reason };
}

/**
 * @param {object} input
 * @param {'RING'|'ANSW'} input.kind
 * @param {boolean} input.signaturePresent
 * @param {boolean} input.signatureValid
 * @param {string|null} input.signerAddress
 * @param {string|null} input.claimedAddress
 * @param {string|null} input.claimedPkx
 * @param {string|null} input.claimedPky
 * @param {string|null} input.signerPkx
 * @param {string|null} input.signerPky
 * @param {number|null} input.timestampMs
 * @param {string|null} input.callId
 * @param {string|null} input.expectedCallId
 * @param {string|null} input.dialedAddress
 * @param {string} input.payloadHash
 * @param {number} input.now
 * @param {{has:Function, add:Function}|null} input.seen
 */
export function judgeCall(input) {
  const kind = input.kind;
  const now = input.now;
  const seen = input.seen;
  if (input.signaturePresent && !input.signatureValid) return reject('bad-signature');
  if (!input.signaturePresent) {
    if (CALL_AUTH_STRICT) return reject('missing-signature');
    return { ok: true, legacy: true, reason: 'missing-signature' };
  }
  if (kind === 'RING') {
    const sameAddress = addressesMatch(input.signerAddress, input.claimedAddress);
    const sameX = !input.claimedPkx || !input.signerPkx
      || input.claimedPkx.toLowerCase() === input.signerPkx.toLowerCase();
    const sameY = !input.claimedPky || !input.signerPky
      || input.claimedPky.toLowerCase() === input.signerPky.toLowerCase();
    if (!sameAddress || !sameX || !sameY) return reject('wrong-signer');
  }
  if (kind === 'ANSW') {
    if (!addressesMatch(input.signerAddress, input.dialedAddress)) return reject('wrong-signer');
    if (input.callId && input.expectedCallId && input.callId !== input.expectedCallId) return reject('stale-call');
    if (!input.callId && CALL_AUTH_STRICT) return reject('missing-call-id');
  }
  if (input.timestampMs == null) {
    if (CALL_AUTH_STRICT) return reject('missing-timestamp');
  } else if (Math.abs(now - input.timestampMs) > CALL_MAX_AGE_MS) {
    return reject('expired');
  }
  const sender = input.signerAddress || input.claimedAddress || '';
  if (seen && input.payloadHash && seen.has(sender, input.payloadHash, now)) return reject('replay');
  if (seen && input.payloadHash) seen.add(sender, input.payloadHash, now);
  const legacy = input.timestampMs == null || (kind === 'ANSW' && !input.callId);
  return { ok: true, legacy, reason: legacy ? 'legacy-unverified' : null };
}
