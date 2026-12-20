/**
 * Public profile records (PLSP v1) and inner secp256k1 signatures.
 *
 * The short Pulse ID is the Elektron address. The on-chain profile binds
 * that address to a compressed pubkey, optional display fields, a sequence
 * number, and a self-signature. Handles are display-only and never used as
 * identity keys. Remote avatar URLs are rejected.
 */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';
import {
  addressesFromPubkey,
  normalizeAddress,
  parseAddress,
  sameAddressKey,
} from '../signaling/addressFormat';
import {
  MAGIC_PLSP,
  extractOpReturnPayload,
  unwrapRecord,
  wrapRecord,
} from './opReturn';

bitcoin.initEccLib(ecc);

export const PROFILE_DOMAIN = 'PULSE_PROFILE_V1';
export const PROFILE_NAME_MAX = 40;
export const PROFILE_HANDLE_MAX = 24;
export const PROFILE_BIO_MAX = 120;
export const PROFILE_EMOJI_MAX = 8;
const HEX_66 = /^[0-9a-fA-F]{66}$/;
const HEX_128 = /^[0-9a-fA-F]{128}$/;
const REMOTE_URL = /^https?:\/\//i;

function asBytes(value) {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === 'string') {
    const hex = value.trim().replace(/^0x/, '');
    if (/^[0-9a-fA-F]+$/.test(hex) && hex.length % 2 === 0) return Buffer.from(hex, 'hex');
  }
  return null;
}

function clip(value, max) {
  return String(value || '').trim().slice(0, max);
}

function hasRemoteUrl(value) {
  return REMOTE_URL.test(String(value || '').trim());
}

export function compressedPubkeyBytes(pubkey) {
  const buf = asBytes(pubkey);
  if (!buf || buf.length !== 33) return null;
  if (buf[0] !== 0x02 && buf[0] !== 0x03) return null;
  try {
    if (!ecc.isPoint(buf)) return null;
  } catch {
    return null;
  }
  return buf;
}

/** Uncompressed pkx/pky matching existing pulseId.js / derivePKXPKY format. */
export function uncompressedCoords(pubkey) {
  const compressed = compressedPubkeyBytes(pubkey);
  if (!compressed) return null;
  try {
    const uncompressed = Buffer.from(ecc.pointCompress(compressed, false));
    if (uncompressed.length !== 65 || uncompressed[0] !== 0x04) return null;
    return {
      pkx: uncompressed.subarray(1, 33).toString('hex'),
      pky: uncompressed.subarray(33, 65).toString('hex'),
    };
  } catch {
    return null;
  }
}

/**
 * Address derived from a compressed pubkey in the same form as targetAddress.
 * Supports both be1q P2WPKH and 1... P2PKH.
 */
export function deriveAddress(pubkey, targetAddress, network = getBitcoinjsNetwork()) {
  const compressed = compressedPubkeyBytes(pubkey);
  if (!compressed) return null;
  const forms = addressesFromPubkey(compressed, network);
  const parsed = parseAddress(targetAddress, network);
  if (!parsed) return null;
  if (parsed.type === 'p2wpkh') return forms.p2wpkh;
  return forms.p2pkh;
}

export function canonicalProfileString(fields) {
  const address = normalizeAddress(fields.address);
  const pubkey = String(fields.pubkey || '').trim().toLowerCase();
  const name = clip(fields.name, PROFILE_NAME_MAX);
  const handle = clip(fields.handle, PROFILE_HANDLE_MAX);
  const bio = clip(fields.bio, PROFILE_BIO_MAX);
  const emoji = clip(fields.emoji, PROFILE_EMOJI_MAX);
  const seq = Number(fields.seq);
  const timestamp = Number(fields.timestamp);
  return `${PROFILE_DOMAIN}|${address}|${pubkey}|${name}|${handle}|${bio}|${emoji}|${seq}|${timestamp}`;
}

function messageHash(message) {
  return Buffer.from(bitcoin.crypto.sha256(Buffer.from(String(message), 'utf8')));
}

export function signProfileMessage(privateKey, message) {
  const key = asBytes(privateKey);
  if (!key || key.length !== 32) throw new Error('Profile signing needs a 32-byte private key');
  const sig = ecc.sign(messageHash(message), key);
  return Buffer.from(sig).toString('hex');
}

export function verifyProfileMessage(pubkey, message, sigHex) {
  const compressed = compressedPubkeyBytes(pubkey);
  const sig = asBytes(sigHex);
  if (!compressed || !sig || sig.length !== 64) return false;
  try {
    return !!ecc.verify(messageHash(message), compressed, sig);
  } catch {
    return false;
  }
}

function rejectRemoteAvatars(input) {
  const fields = ['avatar', 'image', 'picture', 'url', 'photo'];
  for (const key of fields) {
    if (hasRemoteUrl(input?.[key])) return true;
  }
  if (hasRemoteUrl(input?.emoji)) return true;
  return false;
}

export function normalizeProfileFields(input) {
  if (!input || typeof input !== 'object') return null;
  if (rejectRemoteAvatars(input)) return null;
  const address = normalizeAddress(input.address);
  if (!parseAddress(address)) return null;
  const pubkey = String(input.pubkey || '').trim().toLowerCase();
  if (!HEX_66.test(pubkey) || !compressedPubkeyBytes(pubkey)) return null;
  const seq = Number(input.seq);
  const timestamp = Number(input.timestamp);
  if (!Number.isInteger(seq) || seq < 1) return null;
  if (!Number.isInteger(timestamp) || timestamp < 1) return null;
  const emoji = clip(input.emoji, PROFILE_EMOJI_MAX);
  if (hasRemoteUrl(emoji)) return null;
  return {
    address,
    pubkey,
    name: clip(input.name, PROFILE_NAME_MAX),
    handle: clip(input.handle, PROFILE_HANDLE_MAX),
    bio: clip(input.bio, PROFILE_BIO_MAX),
    emoji,
    seq,
    timestamp,
    sig: String(input.sig || '').trim().toLowerCase(),
  };
}

export function signProfileRecord(fields, privateKey) {
  const normalized = normalizeProfileFields({ ...fields, sig: fields.sig || '00'.repeat(64) });
  if (!normalized) throw new Error('Profile fields are not valid');
  const unsigned = { ...normalized };
  delete unsigned.sig;
  const sig = signProfileMessage(privateKey, canonicalProfileString(unsigned));
  return { ...unsigned, sig };
}

export function encodeProfilePayload(record) {
  const normalized = normalizeProfileFields(record);
  if (!normalized || !HEX_128.test(normalized.sig)) {
    throw new Error('Signed profile record is not valid');
  }
  const body = Buffer.from(JSON.stringify({
    address: normalized.address,
    pubkey: normalized.pubkey,
    name: normalized.name,
    handle: normalized.handle,
    bio: normalized.bio,
    emoji: normalized.emoji,
    seq: normalized.seq,
    timestamp: normalized.timestamp,
    sig: normalized.sig,
  }), 'utf8');
  return wrapRecord(MAGIC_PLSP, body);
}

export function decodeProfilePayload(payload) {
  const body = unwrapRecord(payload, MAGIC_PLSP);
  if (!body) return null;
  try {
    const json = JSON.parse(body.toString('utf8'));
    return normalizeProfileFields(json);
  } catch {
    return null;
  }
}

function inputAddresses(tx) {
  const vins = tx?.vin || tx?.ins || [];
  const found = [];
  for (const vin of vins) {
    const addr = vin?.prevout?.scriptpubkey_address
      || vin?.prevout?.address
      || vin?.address
      || null;
    if (addr) found.push(addr);
  }
  return found;
}

export function txSpendsFromAddress(tx, targetAddress) {
  if (!tx || !targetAddress) return false;
  return inputAddresses(tx).some((addr) => sameAddressKey(addr, targetAddress));
}

/**
 * TOFU / pin helper. A missing pin accepts any positive seq.
 * seq < pinnedProfileSeq is a rollback and is rejected.
 */
export function acceptProfileSeq(seq, pinnedProfileSeq) {
  const next = Number(seq);
  if (!Number.isInteger(next) || next < 1) return false;
  if (pinnedProfileSeq == null || pinnedProfileSeq === '') return true;
  const pinned = Number(pinnedProfileSeq);
  if (!Number.isInteger(pinned) || pinned < 1) return true;
  return next >= pinned;
}

/**
 * Strict profile verification.
 * When `tx` is provided, at least one input must spend from targetAddress
 * or its hash160 sibling so a third party cannot overwrite the record.
 */
export function verifyProfileRecord(record, targetAddress, options = {}) {
  const { tx = null, pinnedProfileSeq = null } = options;
  if (rejectRemoteAvatars(record)) {
    return { ok: false, reason: 'remote-avatar' };
  }
  const normalized = normalizeProfileFields(record);
  if (!normalized) return { ok: false, reason: 'invalid-record' };

  const compressed = compressedPubkeyBytes(normalized.pubkey);
  if (!compressed) return { ok: false, reason: 'invalid-point' };
  const coords = uncompressedCoords(compressed);
  if (!coords) return { ok: false, reason: 'invalid-point' };

  const derived = deriveAddress(compressed, targetAddress);
  if (!derived) return { ok: false, reason: 'wrong-address' };
  if (!sameAddressKey(derived, targetAddress)) return { ok: false, reason: 'wrong-address' };
  if (!sameAddressKey(normalized.address, targetAddress)) return { ok: false, reason: 'wrong-address' };

  if (!HEX_128.test(normalized.sig)) return { ok: false, reason: 'bad-signature' };
  const unsigned = { ...normalized };
  delete unsigned.sig;
  if (!verifyProfileMessage(normalized.pubkey, canonicalProfileString(unsigned), normalized.sig)) {
    return { ok: false, reason: 'bad-signature' };
  }

  if (!acceptProfileSeq(normalized.seq, pinnedProfileSeq)) {
    return { ok: false, reason: 'seq-rollback' };
  }

  if (tx && !txSpendsFromAddress(tx, targetAddress)) {
    return { ok: false, reason: 'not-self-spend' };
  }

  return {
    ok: true,
    record: { ...normalized, pkx: coords.pkx, pky: coords.pky },
  };
}

export function profileFromTx(tx, targetAddress, options = {}) {
  const payload = extractOpReturnPayload(tx);
  if (!payload) return { ok: false, reason: 'no-payload' };
  const record = decodeProfilePayload(payload);
  if (!record) return { ok: false, reason: 'not-plsp' };
  return verifyProfileRecord(record, targetAddress, { ...options, tx });
}
