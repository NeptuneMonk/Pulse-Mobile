// Pure cryptographic, Elektron transaction, address, CORS, and Web Push (RFC 8291 / 8292) helpers.
// Zero external dependencies — runs identically on Cloudflare Workers and Node 20+.

const TEXT_ENCODER = new TextEncoder();

export const RING_DUST_LEPTONS = 547n;

// ---------------------------------------------------------------------------
// Byte / Hex / Base64URL helpers
// ---------------------------------------------------------------------------

export function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex) {
  if (typeof hex !== "string") return null;
  const clean = hex.trim().replace(/^0x/i, "");
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    return null;
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function concatBytes(...arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

export function base64UrlEncode(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(str) {
  if (typeof str !== "string" || str.length === 0 || !/^[A-Za-z0-9_-]+={0,2}$/.test(str)) {
    return null;
  }
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  try {
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// SHA-256 & RIPEMD-160 (for Hash160 & Base58Check)
// ---------------------------------------------------------------------------

export async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

export async function doubleSha256(bytes) {
  return sha256(await sha256(bytes));
}

const RL = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
  7, 4, 13, 1, 10, 6, 15, 3, 12, 0, 9, 5, 2, 14, 11, 8,
  3, 10, 14, 4, 9, 15, 8, 1, 2, 7, 0, 6, 13, 11, 5, 12,
  1, 9, 11, 10, 0, 8, 12, 4, 13, 3, 7, 15, 14, 5, 6, 2,
  4, 0, 5, 9, 7, 12, 2, 10, 14, 1, 3, 8, 11, 6, 15, 13,
];
const RR = [
  5, 14, 7, 0, 9, 2, 11, 4, 13, 6, 15, 8, 1, 10, 3, 12,
  6, 11, 3, 7, 0, 13, 5, 10, 14, 15, 8, 12, 4, 9, 1, 2,
  15, 5, 1, 3, 7, 14, 6, 9, 11, 8, 12, 2, 10, 0, 4, 13,
  8, 6, 4, 1, 3, 11, 15, 0, 5, 12, 2, 13, 9, 7, 10, 14,
  12, 15, 10, 4, 1, 5, 8, 7, 6, 2, 13, 14, 0, 3, 9, 11,
];
const SL = [
  11, 14, 15, 12, 5, 8, 7, 9, 11, 13, 14, 15, 6, 7, 9, 8,
  7, 6, 8, 13, 11, 9, 7, 15, 7, 12, 15, 9, 11, 7, 13, 12,
  11, 13, 6, 7, 14, 9, 13, 15, 14, 8, 13, 6, 5, 12, 7, 5,
  11, 12, 14, 15, 14, 15, 9, 8, 9, 14, 5, 6, 8, 6, 5, 12,
  9, 15, 5, 11, 6, 8, 13, 12, 5, 12, 13, 14, 11, 8, 5, 6,
];
const SR = [
  8, 9, 9, 11, 13, 15, 15, 5, 7, 7, 8, 11, 14, 14, 12, 6,
  9, 13, 15, 7, 12, 8, 9, 11, 7, 7, 12, 7, 6, 15, 13, 11,
  9, 7, 15, 11, 8, 6, 6, 14, 12, 13, 5, 14, 13, 13, 7, 5,
  15, 5, 8, 11, 14, 14, 6, 14, 6, 9, 12, 9, 12, 5, 15, 8,
  8, 5, 12, 9, 12, 5, 14, 6, 8, 13, 6, 5, 15, 13, 11, 11,
];
const KL = [0x00000000, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xa953fd4e];
const KR = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x7a6d76e9, 0x00000000];

function rotl(x, n) {
  return ((x << n) | (x >>> (32 - n))) >>> 0;
}

function rmdF(j, x, y, z) {
  if (j < 16) return (x ^ y ^ z) >>> 0;
  if (j < 32) return ((x & y) | (~x & z)) >>> 0;
  if (j < 48) return ((x | ~y) ^ z) >>> 0;
  if (j < 64) return ((x & z) | (y & ~z)) >>> 0;
  return (x ^ (y | ~z)) >>> 0;
}

export function ripemd160(message) {
  const len = message.length;
  const bitLen = BigInt(len) * 8n;
  const padLen = ((55 - (len % 64)) + 64) % 64;
  const totalLen = len + 1 + padLen + 8;
  const buf = new Uint8Array(totalLen);
  buf.set(message, 0);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(totalLen - 8, Number(bitLen & 0xffffffffn), true);
  view.setUint32(totalLen - 4, Number((bitLen >> 32n) & 0xffffffffn), true);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const x = new Uint32Array(16);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      x[i] = view.getUint32(offset + i * 4, true);
    }
    let al = h0, bl = h1, cl = h2, dl = h3, el = h4;
    let ar = h0, br = h1, cr = h2, dr = h3, er = h4;

    for (let j = 0; j < 80; j++) {
      const round = (j / 16) | 0;
      let tl = (al + rmdF(j, bl, cl, dl) + x[RL[j]] + KL[round]) >>> 0;
      tl = (rotl(tl, SL[j]) + el) >>> 0;
      al = el; el = dl; dl = rotl(cl, 10); cl = bl; bl = tl;

      let tr = (ar + rmdF(79 - j, br, cr, dr) + x[RR[j]] + KR[round]) >>> 0;
      tr = (rotl(tr, SR[j]) + er) >>> 0;
      ar = er; er = dr; dr = rotl(cr, 10); cr = br; br = tr;
    }

    const t = (h1 + cl + dr) >>> 0;
    h1 = (h2 + dl + er) >>> 0;
    h2 = (h3 + el + ar) >>> 0;
    h3 = (h4 + al + br) >>> 0;
    h4 = (h0 + bl + cr) >>> 0;
    h0 = t;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, true);
  outView.setUint32(4, h1, true);
  outView.setUint32(8, h2, true);
  outView.setUint32(12, h3, true);
  outView.setUint32(16, h4, true);
  return out;
}

export async function hash160(bytes) {
  return ripemd160(await sha256(bytes));
}

// ---------------------------------------------------------------------------
// Elektron Address Decoding (P2PKH Base58Check "1..." & P2WPKH Bech32 "be1q...")
// ---------------------------------------------------------------------------

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map([...BASE58_ALPHABET].map((ch, idx) => [ch, idx]));

function base58Decode(str) {
  let num = 0n;
  for (let i = 0; i < str.length; i++) {
    const v = BASE58_MAP.get(str[i]);
    if (v === undefined) return null;
    num = num * 58n + BigInt(v);
  }
  const bytes = [];
  while (num > 0n) {
    bytes.push(Number(num & 0xffn));
    num >>= 8n;
  }
  bytes.reverse();
  let leadingZeros = 0;
  while (leadingZeros < str.length && str[leadingZeros] === "1") leadingZeros++;
  const out = new Uint8Array(leadingZeros + bytes.length);
  out.set(bytes, leadingZeros);
  return out;
}

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32_MAP = new Map([...BECH32_CHARSET].map((ch, idx) => [ch, idx]));
const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((top >>> i) & 1) chk ^= BECH32_GEN[i];
    }
  }
  return chk >>> 0;
}

function bech32HrpExpand(hrp) {
  const out = [];
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >>> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

function convertBits(data, fromBits, toBits, pad) {
  let acc = 0;
  let bits = 0;
  const maxv = (1 << toBits) - 1;
  const out = [];
  for (const value of data) {
    if (value < 0 || (value >>> fromBits) !== 0) return null;
    acc = (acc << fromBits) | value;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      out.push((acc >>> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) out.push((acc << (toBits - bits)) & maxv);
  } else if (bits >= fromBits || ((acc << (toBits - bits)) & maxv) !== 0) {
    return null;
  }
  return new Uint8Array(out);
}

function decodeBech32P2wpkh(address) {
  if (address.length < 8 || address.length > 90) return null;
  const hasLower = /[a-z]/.test(address);
  const hasUpper = /[A-Z]/.test(address);
  if (hasLower && hasUpper) return null;
  const lower = address.toLowerCase();
  const sep = lower.lastIndexOf("1");
  if (sep < 1 || sep + 7 > lower.length) return null;
  const hrp = lower.slice(0, sep);
  if (hrp !== "be") return null;

  const data = [];
  for (let i = sep + 1; i < lower.length; i++) {
    const v = BECH32_MAP.get(lower[i]);
    if (v === undefined) return null;
    data.push(v);
  }
  // Witness v0 uses Bech32 constant 1 (BIP-173)
  if (bech32Polymod([...bech32HrpExpand(hrp), ...data]) !== 1) return null;

  const witnessVersion = data[0];
  if (witnessVersion !== 0) return null;
  const payload = data.slice(1, data.length - 6);
  const program = convertBits(payload, 5, 8, false);
  if (!program || program.length !== 20) return null;
  return bytesToHex(program);
}

/**
 * Decode an Elektron mainnet P2PKH ("1...") or P2WPKH ("be1q...") address
 * into its 20-byte hash160 as a 40-char lowercase hex string, or null if invalid.
 */
export async function decodeAddressToHash160(address) {
  if (typeof address !== "string") return null;
  const trimmed = address.trim();
  if (trimmed.length === 0) return null;

  if (trimmed.toLowerCase().startsWith("be1")) {
    return decodeBech32P2wpkh(trimmed);
  }

  if (trimmed.startsWith("1") && trimmed.length >= 26 && trimmed.length <= 35) {
    const raw = base58Decode(trimmed);
    if (!raw || raw.length !== 25) return null;
    if (raw[0] !== 0x00) return null;
    const payload = raw.subarray(0, 21);
    const checksum = raw.subarray(21, 25);
    const hash = await doubleSha256(payload);
    for (let i = 0; i < 4; i++) {
      if (hash[i] !== checksum[i]) return null;
    }
    return bytesToHex(raw.subarray(1, 21));
  }

  return null;
}

// ---------------------------------------------------------------------------
// Raw Elektron Transaction Parsing (Legacy & SegWit)
// ---------------------------------------------------------------------------

class ByteReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.offset = 0;
  }

  remaining() {
    return this.bytes.length - this.offset;
  }

  ensure(n) {
    if (n < 0 || this.offset + n > this.bytes.length) {
      throw new Error("Unexpected EOF in raw transaction");
    }
  }

  readU8() {
    this.ensure(1);
    return this.bytes[this.offset++];
  }

  readU16LE() {
    this.ensure(2);
    const v = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }

  readU32LE() {
    this.ensure(4);
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }

  readU64LE() {
    this.ensure(8);
    const lo = BigInt(this.view.getUint32(this.offset, true));
    const hi = BigInt(this.view.getUint32(this.offset + 4, true));
    this.offset += 8;
    return (hi << 32n) | lo;
  }

  readVarInt() {
    const first = this.readU8();
    if (first < 0xfd) return first;
    if (first === 0xfd) return this.readU16LE();
    if (first === 0xfe) return this.readU32LE();
    const v = this.readU64LE();
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("VarInt overflow");
    }
    return Number(v);
  }

  readSlice(n) {
    this.ensure(n);
    const s = this.bytes.subarray(this.offset, this.offset + n);
    this.offset += n;
    return s;
  }
}

function isPubkeyBytes(buf) {
  if (!buf) return false;
  if (buf.length === 33 && (buf[0] === 0x02 || buf[0] === 0x03)) return true;
  if (buf.length === 65 && buf[0] === 0x04) return true;
  return false;
}

function extractPubkeyFromScriptSig(script) {
  if (!script || script.length === 0) return null;
  let offset = 0;
  let lastPubkey = null;
  while (offset < script.length) {
    const op = script[offset++];
    let pushLen = -1;
    if (op >= 0x01 && op <= 0x4b) {
      pushLen = op;
    } else if (op === 0x4c) {
      if (offset + 1 > script.length) return lastPubkey;
      pushLen = script[offset++];
    } else if (op === 0x4d) {
      if (offset + 2 > script.length) return lastPubkey;
      pushLen = script[offset] | (script[offset + 1] << 8);
      offset += 2;
    } else if (op === 0x4e) {
      if (offset + 4 > script.length) return lastPubkey;
      pushLen = (
        script[offset] |
        (script[offset + 1] << 8) |
        (script[offset + 2] << 16) |
        (script[offset + 3] << 24)
      ) >>> 0;
      offset += 4;
    } else {
      continue;
    }
    if (offset + pushLen > script.length) return lastPubkey;
    const chunk = script.subarray(offset, offset + pushLen);
    offset += pushLen;
    if (isPubkeyBytes(chunk)) lastPubkey = chunk;
  }
  return lastPubkey;
}

function extractHash160FromOutputScript(script) {
  // P2PKH: OP_DUP OP_HASH160 PUSH20 <20B> OP_EQUALVERIFY OP_CHECKSIG
  if (
    script.length === 25 &&
    script[0] === 0x76 &&
    script[1] === 0xa9 &&
    script[2] === 0x14 &&
    script[23] === 0x88 &&
    script[24] === 0xac
  ) {
    return bytesToHex(script.subarray(3, 23));
  }
  // P2WPKH: OP_0 PUSH20 <20B>
  if (script.length === 22 && script[0] === 0x00 && script[1] === 0x14) {
    return bytesToHex(script.subarray(2, 22));
  }
  return null;
}

/**
 * Parse a raw Elektron transaction hex string and extract:
 * - ringHash160s: Set of 20-byte hash160 hex strings paid exactly 547 leptons (P2PKH or P2WPKH)
 * - spenderHash160s: Set of 20-byte hash160 hex strings derived from P2PKH scriptSig or P2WPKH witness pubkeys
 */
export async function parseRingTx(hex) {
  const bytes = hexToBytes(hex);
  if (!bytes || bytes.length < 10) {
    throw new Error("Invalid transaction hex");
  }
  const reader = new ByteReader(bytes);
  reader.readU32LE(); // version

  let hasWitness = false;
  if (reader.remaining() >= 2 && bytes[reader.offset] === 0x00 && bytes[reader.offset + 1] === 0x01) {
    hasWitness = true;
    reader.offset += 2;
  }

  const vinCount = reader.readVarInt();
  const scriptSigs = [];
  for (let i = 0; i < vinCount; i++) {
    reader.readSlice(32); // prev txid
    reader.readU32LE();   // prev vout
    const scriptLen = reader.readVarInt();
    scriptSigs.push(reader.readSlice(scriptLen));
    reader.readU32LE();   // sequence
  }

  const voutCount = reader.readVarInt();
  const ringHash160s = new Set();
  for (let i = 0; i < voutCount; i++) {
    const value = reader.readU64LE();
    const scriptLen = reader.readVarInt();
    const script = reader.readSlice(scriptLen);
    if (value === RING_DUST_LEPTONS) {
      const h = extractHash160FromOutputScript(script);
      if (h) ringHash160s.add(h);
    }
  }

  const witnessPubkeys = [];
  if (hasWitness) {
    for (let i = 0; i < vinCount; i++) {
      const stackCount = reader.readVarInt();
      let lastPubkey = null;
      for (let j = 0; j < stackCount; j++) {
        const itemLen = reader.readVarInt();
        const item = reader.readSlice(itemLen);
        if (isPubkeyBytes(item)) lastPubkey = item;
      }
      if (lastPubkey) witnessPubkeys.push(lastPubkey);
    }
  }

  reader.readU32LE(); // locktime

  const spenderHash160s = new Set();
  if (ringHash160s.size > 0) {
    const pubkeys = [];
    for (const s of scriptSigs) {
      const pk = extractPubkeyFromScriptSig(s);
      if (pk) pubkeys.push(pk);
    }
    for (const pk of witnessPubkeys) pubkeys.push(pk);
    for (const pk of pubkeys) {
      spenderHash160s.add(bytesToHex(await hash160(pk)));
    }
  }

  return { ringHash160s, spenderHash160s };
}

// ---------------------------------------------------------------------------
// Push Subscription & Endpoint Allowlist Validation
// ---------------------------------------------------------------------------

const EXACT_PUSH_HOSTS = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);

const SUFFIX_PUSH_HOSTS = [
  ".push.apple.com",
  ".notify.windows.com",
];

export function validatePushEndpoint(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length === 0 || endpoint.length > 2048) {
    return null;
  }
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!url.pathname || url.pathname === "/") return null;
  if (url.port && url.port !== "443") return null;

  const host = url.hostname.toLowerCase();
  if (!host || host.endsWith(".")) return null;
  if (EXACT_PUSH_HOSTS.has(host)) return url.toString();

  for (const suffix of SUFFIX_PUSH_HOSTS) {
    if (host.endsWith(suffix)) {
      const prefix = host.slice(0, host.length - suffix.length);
      if (prefix.length > 0 && /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(prefix)) {
        return url.toString();
      }
    }
  }
  return null;
}

export function validateSubscription(subscription) {
  if (!subscription || typeof subscription !== "object") {
    return { ok: false, error: "Missing subscription object" };
  }
  const endpoint = validatePushEndpoint(subscription.endpoint);
  if (!endpoint) {
    return { ok: false, error: "Push endpoint is not an allowed HTTPS browser push host" };
  }
  const keys = subscription.keys;
  if (!keys || typeof keys !== "object") {
    return { ok: false, error: "Missing subscription.keys" };
  }
  const p256dhBytes = base64UrlDecode(keys.p256dh);
  if (!p256dhBytes || p256dhBytes.length !== 65 || p256dhBytes[0] !== 0x04) {
    return { ok: false, error: "Invalid subscription.keys.p256dh (expected 65-byte uncompressed P-256 key)" };
  }
  const authBytes = base64UrlDecode(keys.auth);
  if (!authBytes || authBytes.length !== 16) {
    return { ok: false, error: "Invalid subscription.keys.auth (expected 16-byte secret)" };
  }
  return {
    ok: true,
    endpoint,
    p256dh: base64UrlEncode(p256dhBytes),
    auth: base64UrlEncode(authBytes),
  };
}

// ---------------------------------------------------------------------------
// CORS Helpers
// ---------------------------------------------------------------------------

export function isAllowedOrigin(origin, allowedOrigin = "https://pulsemobile.app") {
  if (!origin || typeof origin !== "string") return false;
  return origin === allowedOrigin || origin === "http://localhost:3000";
}

export function buildCorsHeaders(origin, allowedOrigin = "https://pulsemobile.app") {
  const headers = new Headers();
  headers.set("Vary", "Origin");
  if (isAllowedOrigin(origin, allowedOrigin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "86400");
  }
  return headers;
}

// ---------------------------------------------------------------------------
// VAPID JWT (RFC 8292, ES256) via Web Crypto
// ---------------------------------------------------------------------------

export async function createVapidAuthHeader({
  endpoint,
  subject,
  publicKey,
  privateJwk,
  nowSec = Math.floor(Date.now() / 1000),
}) {
  const aud = new URL(endpoint).origin;
  const headerB64 = base64UrlEncode(TEXT_ENCODER.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payloadB64 = base64UrlEncode(
    TEXT_ENCODER.encode(JSON.stringify({ aud, exp: nowSec + 12 * 3600, sub: subject }))
  );
  const signingInput = `${headerB64}.${payloadB64}`;

  const jwk = typeof privateJwk === "string" ? JSON.parse(privateJwk) : privateJwk;
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );

  // Web Crypto ECDSA sign returns raw 64-byte IEEE P1363 (r || s), matching JWS ES256.
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      TEXT_ENCODER.encode(signingInput)
    )
  );
  const jwt = `${signingInput}.${base64UrlEncode(sig)}`;
  return `vapid t=${jwt}, k=${publicKey}`;
}

// ---------------------------------------------------------------------------
// Web Push Payload Encryption (RFC 8291 + RFC 8188 aes128gcm) via Web Crypto
// ---------------------------------------------------------------------------

async function hkdfDeriveBytes(ikm, salt, info, lengthBytes) {
  const baseKey = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    baseKey,
    lengthBytes * 8
  );
  return new Uint8Array(bits);
}

/**
 * Encrypt a Web Push payload according to RFC 8291 / RFC 8188 (aes128gcm).
 * @param {{ payload: string | Uint8Array, p256dh: string, auth: string }} input
 * @returns {Promise<Uint8Array>}
 */
export async function encryptWebPushPayload({ payload, p256dh, auth }) {
  const plaintext = typeof payload === "string" ? TEXT_ENCODER.encode(payload) : payload;
  const uaPublicBytes = base64UrlDecode(p256dh);
  const authSecretBytes = base64UrlDecode(auth);
  if (!uaPublicBytes || uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error("Invalid p256dh public key");
  }
  if (!authSecretBytes || authSecretBytes.length !== 16) {
    throw new Error("Invalid auth secret");
  }

  // 1. Ephemeral application server ECDH P-256 keypair
  const asKeyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", asKeyPair.publicKey));

  // 2. ECDH shared secret with user agent public key
  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaPublicKey },
      asKeyPair.privateKey,
      256
    )
  );

  // 3. RFC 8291 Section 3.3: IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info\0" || ua_pub || as_pub, 32)
  const keyInfo = concatBytes(
    TEXT_ENCODER.encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicBytes
  );
  const ikm = await hkdfDeriveBytes(ecdhSecret, authSecretBytes, keyInfo, 32);

  // 4. Random 16-byte salt & RFC 8188 CEK (16B) + NONCE (12B)
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdfDeriveBytes(
    ikm,
    salt,
    TEXT_ENCODER.encode("Content-Encoding: aes128gcm\0"),
    16
  );
  const nonce = await hkdfDeriveBytes(
    ikm,
    salt,
    TEXT_ENCODER.encode("Content-Encoding: nonce\0"),
    12
  );

  // 5. Pad with final-record delimiter 0x02 and encrypt with AES-128-GCM
  const padded = concatBytes(plaintext, Uint8Array.of(0x02));
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, padded)
  );

  // 6. RFC 8188 header: salt(16) || rs(4 BE) || idlen(1=65) || asPublicBytes(65)
  const header = new Uint8Array(16 + 4 + 1 + asPublicBytes.length);
  header.set(salt, 0);
  const rs = 4096;
  new DataView(header.buffer).setUint32(16, rs, false);
  header[20] = asPublicBytes.length;
  header.set(asPublicBytes, 21);

  return concatBytes(header, ciphertext);
}
