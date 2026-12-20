/**
 * Elektron signaling addresses.
 *
 * Pulse still generates legacy P2PKH (`1...`). The same hash160 also has a
 * witness v0 P2WPKH form (`be1q...`, hrp `be`). These helpers treat those
 * two strings as one key. They do not change which address a new wallet gets.
 */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';

const ECPair = ECPairFactory(ecc);
bitcoin.initEccLib(ecc);

function asBuffer(value) {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  return null;
}

function isCompressedPubkey(pubkey) {
  const buf = asBuffer(pubkey);
  return !!(buf && buf.length === 33 && (buf[0] === 0x02 || buf[0] === 0x03));
}

/** Lowercase a Bech32 address. Leave a Base58 address unchanged. */
export function normalizeAddress(address) {
  const raw = String(address || '').trim();
  if (!raw) return '';
  if (/^(bc|tb|bcrt|be)1/i.test(raw)) return raw.toLowerCase();
  return raw;
}

/**
 * Parse a P2PKH `1...` address or a witness v0 20-byte `be1q...` address.
 * @returns {{ type: 'p2pkh'|'p2wpkh', hash160: Buffer, address: string } | null}
 */
export function parseAddress(address, network = getBitcoinjsNetwork()) {
  const normalized = normalizeAddress(address);
  if (!normalized) return null;
  try {
    const decoded = bitcoin.address.fromBase58Check(normalized);
    if (decoded.version !== network.pubKeyHash) return null;
    if (!decoded.hash || decoded.hash.length !== 20) return null;
    return { type: 'p2pkh', hash160: Buffer.from(decoded.hash), address: normalized };
  } catch { /* not base58 */ }
  try {
    const decoded = bitcoin.address.fromBech32(normalized);
    if (decoded.prefix !== network.bech32) return null;
    if (decoded.version !== 0 || !decoded.data || decoded.data.length !== 20) return null;
    return { type: 'p2wpkh', hash160: Buffer.from(decoded.data), address: normalized };
  } catch {
    return null;
  }
}

/** 20-byte hash160, or null when the string is not a supported address. */
export function addressHash160(address, network = getBitcoinjsNetwork()) {
  const parsed = parseAddress(address, network);
  return parsed ? parsed.hash160 : null;
}

/**
 * True when both strings are the same key: identical text, or the same
 * hash160 in `1...` and `be1q...` form. Bech32 case does not matter.
 */
export function sameAddressKey(a, b, network = getBitcoinjsNetwork()) {
  if (!a || !b) return false;
  if (a === b) return true;
  const left = normalizeAddress(a);
  const right = normalizeAddress(b);
  if (left && left === right) return true;
  const hashA = addressHash160(left, network);
  const hashB = addressHash160(right, network);
  if (!hashA || !hashB) return false;
  return hashA.equals(hashB);
}

/**
 * P2PKH and, for a compressed key, P2WPKH. An uncompressed key has no
 * witness address.
 */
export function addressesFromPubkey(pubkey, network = getBitcoinjsNetwork()) {
  const buf = asBuffer(pubkey);
  if (!buf) return { p2pkh: null, p2wpkh: null };
  let p2pkh = null;
  try {
    p2pkh = bitcoin.payments.p2pkh({ pubkey: buf, network }).address || null;
  } catch {
    p2pkh = null;
  }
  let p2wpkh = null;
  if (isCompressedPubkey(buf)) {
    try {
      p2wpkh = bitcoin.payments.p2wpkh({ pubkey: buf, network }).address || null;
    } catch {
      p2wpkh = null;
    }
  }
  return { p2pkh, p2wpkh };
}

/** Both address forms for a WIF. Uncompressed WIFs return p2wpkh: null. */
export function addressesFromWif(wif, network = getBitcoinjsNetwork()) {
  const keyPair = ECPair.fromWIF(String(wif || '').trim(), network);
  return {
    ...addressesFromPubkey(keyPair.publicKey, network),
    compressed: keyPair.compressed !== false,
  };
}

/**
 * The other form of this key: `1...` -> `be1q...`, `be1q...` -> `1...`.
 * Null when the input is not a supported address.
 */
export function companionAddress(address, network = getBitcoinjsNetwork()) {
  const parsed = parseAddress(address, network);
  if (!parsed) return null;
  if (parsed.type === 'p2pkh') {
    return bitcoin.address.toBech32(parsed.hash160, 0, network.bech32);
  }
  return bitcoin.address.toBase58Check(parsed.hash160, network.pubKeyHash);
}

/** Unique lookup forms, P2PKH first. Falls back to the trimmed input. */
export function addressForms(address, network = getBitcoinjsNetwork()) {
  const parsed = parseAddress(address, network);
  if (!parsed) {
    const raw = normalizeAddress(address);
    return raw ? [raw] : [];
  }
  const p2pkh = bitcoin.address.toBase58Check(parsed.hash160, network.pubKeyHash);
  const p2wpkh = bitcoin.address.toBech32(parsed.hash160, 0, network.bech32);
  return [p2pkh, p2wpkh];
}
