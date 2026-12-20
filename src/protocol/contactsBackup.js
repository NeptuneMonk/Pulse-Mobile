/**
 * Encrypted contacts backup (PLSB v1).
 *
 * AES-256-GCM via Web Crypto. The identity private key is stretched with
 * HKDF-SHA256. A fresh 16-byte salt and 12-byte IV are drawn on every
 * publish. AAD binds version, address, and type. Plaintext is length-prefixed
 * and padded to fixed size buckets so tx size does not leak contact count.
 *
 * This module does not use src/crypto/ecies.js (AES-256-CBC, no MAC).
 */
import { Buffer } from 'buffer';
import { normalizeAddress, sameAddressKey } from '../signaling/addressFormat';
import {
  MAGIC_PLSB,
  unwrapRecord,
  wrapRecord,
} from './opReturn';

export const BACKUP_INFO = 'pulse-contacts-backup-v1';
export const BACKUP_SALT_BYTES = 16;
export const BACKUP_IV_BYTES = 12;
export const BACKUP_TYPE = 'contacts_backup';
export const SMALL_BUCKET = 512;
export const LARGE_BUCKET_STEP = 1024;

function webCrypto() {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && cryptoObj.subtle) return cryptoObj;
  throw new Error('Web Crypto AES-GCM is not available');
}

function asBytes(value) {
  if (!value) return null;
  if (value instanceof Uint8Array) return value;
  if (Buffer.isBuffer(value)) return new Uint8Array(value);
  if (typeof value === 'string') {
    const hex = value.trim().replace(/^0x/, '');
    if (/^[0-9a-fA-F]+$/.test(hex) && hex.length % 2 === 0) {
      return Uint8Array.from(Buffer.from(hex, 'hex'));
    }
  }
  return null;
}

function randomBytes(length) {
  const out = new Uint8Array(length);
  webCrypto().getRandomValues(out);
  return out;
}

export function backupAad({ address }) {
  const canonical = {
    version: 1,
    address: normalizeAddress(address),
    type: BACKUP_TYPE,
  };
  return new TextEncoder().encode(JSON.stringify(canonical));
}

export function paddedBucketSize(needed) {
  const size = Math.max(0, Number(needed) || 0);
  if (size <= SMALL_BUCKET) return SMALL_BUCKET;
  if (size <= LARGE_BUCKET_STEP) return LARGE_BUCKET_STEP;
  return Math.ceil(size / LARGE_BUCKET_STEP) * LARGE_BUCKET_STEP;
}

export function padPlaintext(plainBytes) {
  const plain = plainBytes instanceof Uint8Array ? plainBytes : new Uint8Array(plainBytes);
  const needed = 4 + plain.length;
  const bucket = paddedBucketSize(needed);
  const out = new Uint8Array(bucket);
  out[0] = (plain.length >>> 24) & 0xff;
  out[1] = (plain.length >>> 16) & 0xff;
  out[2] = (plain.length >>> 8) & 0xff;
  out[3] = plain.length & 0xff;
  out.set(plain, 4);
  if (bucket > needed) {
    webCrypto().getRandomValues(out.subarray(needed));
  }
  return out;
}

export function unpadPlaintext(padded) {
  const buf = padded instanceof Uint8Array ? padded : new Uint8Array(padded);
  if (buf.length < 4) return null;
  const length = ((buf[0] << 24) | (buf[1] << 16) | (buf[2] << 8) | buf[3]) >>> 0;
  if (length > buf.length - 4) return null;
  if (paddedBucketSize(4 + length) !== buf.length) return null;
  return buf.subarray(4, 4 + length);
}

async function deriveAesKey(privateKey, salt) {
  const ikm = asBytes(privateKey);
  if (!ikm || ikm.length !== 32) throw new Error('Contacts backup needs a 32-byte identity private key');
  const cryptoObj = webCrypto();
  const baseKey = await cryptoObj.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveKey']);
  return cryptoObj.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt,
      info: new TextEncoder().encode(BACKUP_INFO),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function serializeContacts(contacts) {
  return (Array.isArray(contacts) ? contacts : []).map((row) => ({
    name: row?.name || '',
    address: normalizeAddress(row?.address),
    pkx: String(row?.pkx || '').trim().toLowerCase(),
    pky: String(row?.pky || '').trim().toLowerCase(),
    handle: row?.handle || '',
    note: row?.note || '',
    emoji: row?.emoji || '',
    avatar: row?.avatar || '',
    addedAt: row?.addedAt || 0,
    profileSeq: row?.profileSeq || 0,
  }));
}

export function encodeBackupPlaintext({ seq, updatedAt, contacts }) {
  const body = {
    version: 1,
    seq: Number(seq),
    updatedAt: Number(updatedAt),
    contacts: serializeContacts(contacts),
  };
  return new TextEncoder().encode(JSON.stringify(body));
}

export function decodeBackupPlaintext(bytes) {
  try {
    const json = JSON.parse(new TextDecoder().decode(bytes));
    if (!json || json.version !== 1) return null;
    const seq = Number(json.seq);
    if (!Number.isInteger(seq) || seq < 1) return null;
    return {
      version: 1,
      seq,
      updatedAt: Number(json.updatedAt) || 0,
      contacts: Array.isArray(json.contacts) ? json.contacts : [],
    };
  } catch {
    return null;
  }
}

/**
 * Encrypt a contacts backup. Returns the PLSB payload bytes
 * (magic || version || salt || iv || ciphertext||tag) plus the random salt/IV.
 */
export async function encryptContactsBackup({
  privateKey,
  address,
  seq,
  updatedAt = Math.floor(Date.now() / 1000),
  contacts,
  salt = null,
  iv = null,
}) {
  const saltBytes = salt ? asBytes(salt) : randomBytes(BACKUP_SALT_BYTES);
  const ivBytes = iv ? asBytes(iv) : randomBytes(BACKUP_IV_BYTES);
  if (!saltBytes || saltBytes.length !== BACKUP_SALT_BYTES) {
    throw new Error('Contacts backup salt must be 16 bytes');
  }
  if (!ivBytes || ivBytes.length !== BACKUP_IV_BYTES) {
    throw new Error('Contacts backup IV must be 12 bytes');
  }
  const key = await deriveAesKey(privateKey, saltBytes);
  const padded = padPlaintext(encodeBackupPlaintext({ seq, updatedAt, contacts }));
  const cipher = await webCrypto().subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes, additionalData: backupAad({ address }), tagLength: 128 },
    key,
    padded,
  );
  const envelope = Buffer.concat([
    Buffer.from(saltBytes),
    Buffer.from(ivBytes),
    Buffer.from(cipher),
  ]);
  return {
    payload: wrapRecord(MAGIC_PLSB, envelope),
    salt: Buffer.from(saltBytes),
    iv: Buffer.from(ivBytes),
    paddedLength: padded.length,
  };
}

export async function decryptContactsBackup({ privateKey, address, payload, aadAddress = null }) {
  const body = unwrapRecord(payload, MAGIC_PLSB);
  if (!body || body.length < BACKUP_SALT_BYTES + BACKUP_IV_BYTES + 16) return null;
  const salt = body.subarray(0, BACKUP_SALT_BYTES);
  const iv = body.subarray(BACKUP_SALT_BYTES, BACKUP_SALT_BYTES + BACKUP_IV_BYTES);
  const cipher = body.subarray(BACKUP_SALT_BYTES + BACKUP_IV_BYTES);
  try {
    const key = await deriveAesKey(privateKey, salt);
    const padded = await webCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: backupAad({ address: aadAddress || address }),
        tagLength: 128,
      },
      key,
      cipher,
    );
    const plain = unpadPlaintext(new Uint8Array(padded));
    if (!plain) return null;
    return decodeBackupPlaintext(plain);
  } catch {
    return null;
  }
}

function contactKey(contact) {
  return normalizeAddress(contact?.address);
}

function pinnedPubkey(contact) {
  const pkx = String(contact?.pkx || '').trim().toLowerCase();
  const pky = String(contact?.pky || '').trim().toLowerCase();
  if (pkx && pky) return { pkx, pky };
  return null;
}

/**
 * Non-destructive restore merge. Local contacts are never dropped.
 * A pinned local pubkey is never replaced by a restored key for the same
 * hash160. Restored-only contacts are appended.
 */
export function mergeRestoredContacts(localContacts, restoredContacts) {
  const local = Array.isArray(localContacts) ? localContacts : [];
  const restored = Array.isArray(restoredContacts) ? restoredContacts : [];
  const merged = local.map((row) => ({ ...row }));

  for (const incoming of restored) {
    const address = contactKey(incoming);
    if (!address) continue;
    const index = merged.findIndex((row) => sameAddressKey(row.address, address) || contactKey(row) === address);
    if (index < 0) {
      merged.push({ ...incoming, address });
      continue;
    }
    const current = merged[index];
    const localPin = pinnedPubkey(current);
    const restoredPin = pinnedPubkey(incoming);
    const next = {
      ...incoming,
      ...current,
      address: current.address || address,
    };
    if (localPin) {
      next.pkx = localPin.pkx;
      next.pky = localPin.pky;
    } else if (restoredPin) {
      next.pkx = restoredPin.pkx;
      next.pky = restoredPin.pky;
    }
    if (!current.name && incoming.name) next.name = incoming.name;
    if (!current.handle && incoming.handle) next.handle = incoming.handle;
    if (!current.note && incoming.note) next.note = incoming.note;
    if (!current.emoji && incoming.emoji) next.emoji = incoming.emoji;
    if (!current.avatar && incoming.avatar) next.avatar = incoming.avatar;
    if (!current.addedAt && incoming.addedAt) next.addedAt = incoming.addedAt;
    const localSeq = Number(current.profileSeq) || 0;
    const restoredSeq = Number(incoming.profileSeq) || 0;
    next.profileSeq = Math.max(localSeq, restoredSeq);
    merged[index] = next;
  }
  return merged;
}
