import test from "node:test";
import assert from "node:assert/strict";
import {
  base64UrlDecode,
  base64UrlEncode,
  buildCorsHeaders,
  bytesToHex,
  concatBytes,
  createVapidAuthHeader,
  decodeAddressToHash160,
  encryptWebPushPayload,
  hash160,
  hexToBytes,
  isAllowedOrigin,
  parseRingTx,
  ripemd160,
  validatePushEndpoint,
  validateSubscription,
} from "../src/lib.js";

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

// Helper: build a valid raw legacy or SegWit transaction hex for fixtures
function u32LE(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
}
function u64LE(n) {
  const v = BigInt(n);
  const b = new Uint8Array(8);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, Number(v & 0xffffffffn), true);
  dv.setUint32(4, Number((v >> 32n) & 0xffffffffn), true);
  return b;
}
function varInt(n) {
  if (n < 0xfd) return Uint8Array.of(n);
  if (n <= 0xffff) return Uint8Array.of(0xfd, n & 0xff, (n >> 8) & 0xff);
  throw new Error("varInt > 65535 not needed in test");
}
function p2pkhScript(h160Bytes) {
  return concatBytes(Uint8Array.of(0x76, 0xa9, 0x14), h160Bytes, Uint8Array.of(0x88, 0xac));
}
function p2wpkhScript(h160Bytes) {
  return concatBytes(Uint8Array.of(0x00, 0x14), h160Bytes);
}

// Helper: independent RFC 8291 + RFC 8188 aes128gcm decryptor for round-trip verification
async function decryptAes128Gcm({ body, uaKeyPair, uaPublicBytes, authSecretBytes }) {
  const salt = body.subarray(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(16, false);
  assert.equal(rs, 4096);
  const idlen = body[20];
  assert.equal(idlen, 65);
  const asPublicBytes = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);

  const asPublicKey = await crypto.subtle.importKey(
    "raw",
    asPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: asPublicKey }, uaKeyPair.privateKey, 256)
  );

  async function hkdf(ikm, s, info, len) {
    const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: s, info }, k, len * 8));
  }

  const keyInfo = concatBytes(TEXT_ENCODER.encode("WebPush: info\0"), uaPublicBytes, asPublicBytes);
  const ikm = await hkdf(ecdhSecret, authSecretBytes, keyInfo, 32);
  const cek = await hkdf(ikm, salt, TEXT_ENCODER.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(ikm, salt, TEXT_ENCODER.encode("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["decrypt"]);
  const padded = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, aesKey, ciphertext));
  // Strip trailing 0x00 padding and final-record 0x02 delimiter
  let end = padded.length - 1;
  while (end >= 0 && padded[end] === 0x00) end--;
  assert.equal(padded[end], 0x02, "Expected RFC 8188 final-record delimiter 0x02");
  return TEXT_DECODER.decode(padded.subarray(0, end));
}

test("RIPEMD-160 and Hash160 match standard vectors", async () => {
  assert.equal(bytesToHex(ripemd160(new Uint8Array(0))), "9c1185a5c5e9fc54612808977ee8f548b2258d31");
  assert.equal(bytesToHex(ripemd160(TEXT_ENCODER.encode("abc"))), "8eb208f7e05d987a9b044a8e98c6b087f15a0bfc");

  // Genesis uncompressed pubkey -> 1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa
  const genesisPub = hexToBytes(
    "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f"
  );
  assert.equal(bytesToHex(await hash160(genesisPub)), "62e907b15cbf27d5425399ebf6f0fb50ebb88f18");
});

test("Base58Check (1...) and Bech32 (be1q...) Elektron address decoding", async () => {
  // Known valid P2PKH address (version 0x00)
  assert.equal(
    await decodeAddressToHash160("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"),
    "62e907b15cbf27d5425399ebf6f0fb50ebb88f18"
  );

  // Known valid Elektron P2WPKH address (be1q... for hash160 751e76e8199196d454941c45d1b3a323f1433bd6)
  // Construct valid be1q... for hash160 751e76e8199196d454941c45d1b3a323f1433bd6:
  // (Same witness program as BIP-173 test vector bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4, with HRP "be")
  const bech32Charset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  function polymod(values) {
    const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let chk = 1;
    for (const v of values) {
      const top = chk >>> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ v;
      for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= gen[i];
    }
    return chk >>> 0;
  }
  function encodeBech32(hrp, progBytes) {
    // 8-to-5 bits
    const data = [0]; // witness v0
    let acc = 0, bits = 0;
    for (const b of progBytes) {
      acc = (acc << 8) | b;
      bits += 8;
      while (bits >= 5) { bits -= 5; data.push((acc >>> bits) & 31); }
    }
    if (bits > 0) data.push((acc << (5 - bits)) & 31);
    const hrpExp = [...hrp].map(c => c.charCodeAt(0) >>> 5).concat([0], [...hrp].map(c => c.charCodeAt(0) & 31));
    const mod = polymod([...hrpExp, ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
    const chk = Array.from({ length: 6 }, (_, i) => (mod >>> (5 * (5 - i))) & 31);
    return hrp + "1" + [...data, ...chk].map(d => bech32Charset[d]).join("");
  }

  const progHex = "751e76e8199196d454941c45d1b3a323f1433bd6";
  const beAddr = encodeBech32("be", hexToBytes(progHex));
  assert.ok(beAddr.startsWith("be1q"));
  assert.equal(await decodeAddressToHash160(beAddr), progHex);
  assert.equal(await decodeAddressToHash160(beAddr.toUpperCase()), progHex);

  // Reject invalid addresses
  assert.equal(await decodeAddressToHash160("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb"), null); // bad checksum
  assert.equal(await decodeAddressToHash160("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"), null); // wrong HRP (bc)
  assert.equal(await decodeAddressToHash160("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy"), null); // P2SH
  assert.equal(await decodeAddressToHash160("Be1q" + beAddr.slice(4)), null); // mixed case
  assert.equal(await decodeAddressToHash160(""), null);
  assert.equal(await decodeAddressToHash160("not-an-address"), null);
});

test("parseRingTx extracts 547-lepton P2PKH outputs and excludes self-sent spender hash160", async () => {
  // Caller compressed pubkey (33 bytes)
  const callerPub = hexToBytes("0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798");
  const callerHash160 = await hash160(callerPub);
  const recipientHash160 = hexToBytes("62e907b15cbf27d5425399ebf6f0fb50ebb88f18");

  // Fake DER sig (71 bytes) + callerPub (33 bytes) in P2PKH scriptSig
  const fakeSig = new Uint8Array(71).fill(0x30);
  const scriptSig = concatBytes(Uint8Array.of(fakeSig.length), fakeSig, Uint8Array.of(callerPub.length), callerPub);

  // Build legacy RING tx:
  // vout[0]: 547 leptons -> recipient P2PKH
  // vout[1]: 547 leptons -> caller P2PKH (self-echo dust)
  // vout[2]: 548 leptons -> recipient P2PKH (ANSW dust, must NOT trigger RING)
  // vout[3]: 50000 leptons -> caller change
  const out0Script = p2pkhScript(recipientHash160);
  const out1Script = p2pkhScript(callerHash160);
  const rawTx = concatBytes(
    u32LE(2), // version
    varInt(1), // 1 input
    new Uint8Array(32).fill(0xaa), // prev txid
    u32LE(0), // prev vout
    varInt(scriptSig.length),
    scriptSig,
    u32LE(0xffffffff), // sequence
    varInt(4), // 4 outputs
    u64LE(547), varInt(out0Script.length), out0Script,
    u64LE(547), varInt(out1Script.length), out1Script,
    u64LE(548), varInt(out0Script.length), out0Script,
    u64LE(50000), varInt(out1Script.length), out1Script,
    u32LE(0) // locktime
  );

  const parsed = await parseRingTx(bytesToHex(rawTx));
  assert.ok(parsed.ringHash160s.has(bytesToHex(recipientHash160)));
  assert.ok(parsed.ringHash160s.has(bytesToHex(callerHash160)));
  assert.ok(parsed.spenderHash160s.has(bytesToHex(callerHash160)));

  const notifyTargets = [...parsed.ringHash160s].filter((h) => !parsed.spenderHash160s.has(h));
  assert.deepEqual(notifyTargets, [bytesToHex(recipientHash160)]);
});

test("parseRingTx parses SegWit (BIP-141) P2WPKH 547-lepton outputs and witness spenders", async () => {
  const callerPub = hexToBytes("03c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5");
  const callerHash160 = await hash160(callerPub);
  const recipientHash160 = hexToBytes("751e76e8199196d454941c45d1b3a323f1433bd6");

  const out0Script = p2wpkhScript(recipientHash160);
  const fakeSig = new Uint8Array(72).fill(0x30);

  const rawSegwitTx = concatBytes(
    u32LE(2), // version
    Uint8Array.of(0x00, 0x01), // SegWit marker & flag
    varInt(1), // 1 input
    new Uint8Array(32).fill(0xbb),
    u32LE(1),
    varInt(0), // empty scriptSig for P2WPKH
    u32LE(0xfffffffd),
    varInt(1), // 1 output
    u64LE(547), varInt(out0Script.length), out0Script,
    // Witness for input 0: [sig, pubkey]
    varInt(2),
    varInt(fakeSig.length), fakeSig,
    varInt(callerPub.length), callerPub,
    u32LE(0) // locktime
  );

  const parsed = await parseRingTx(bytesToHex(rawSegwitTx));
  assert.deepEqual([...parsed.ringHash160s], [bytesToHex(recipientHash160)]);
  assert.deepEqual([...parsed.spenderHash160s], [bytesToHex(callerHash160)]);
});

test("RFC 8291 aes128gcm encryption round-trips cleanly", async () => {
  const uaKeyPair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaPublicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", uaKeyPair.publicKey));
  const authSecretBytes = crypto.getRandomValues(new Uint8Array(16));

  const payload = JSON.stringify({ t: "ring" });
  const encrypted = await encryptWebPushPayload({
    payload,
    p256dh: base64UrlEncode(uaPublicBytes),
    auth: base64UrlEncode(authSecretBytes),
  });

  // 86-byte RFC 8188 header + plaintext + 1B delimiter + 16B GCM tag
  assert.equal(encrypted.length, 86 + payload.length + 1 + 16);

  const decrypted = await decryptAes128Gcm({
    body: encrypted,
    uaKeyPair,
    uaPublicBytes,
    authSecretBytes,
  });
  assert.equal(decrypted, payload);
});

test("VAPID JWT ES256 header signs and verifies with Web Crypto", async () => {
  const vapidKeyPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const privateJwk = await crypto.subtle.exportKey("jwk", vapidKeyPair.privateKey);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", vapidKeyPair.publicKey));
  const publicKeyB64 = base64UrlEncode(publicRaw);

  const nowSec = 1766450000;
  const authHeader = await createVapidAuthHeader({
    endpoint: "https://fcm.googleapis.com/fcm/send/example-token-123",
    subject: "mailto:admin@pulsemobile.app",
    publicKey: publicKeyB64,
    privateJwk,
    nowSec,
  });

  assert.ok(authHeader.startsWith("vapid t="));
  const match = authHeader.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(match);
  const [, jwt, k] = match;
  assert.equal(k, publicKeyB64);

  const [hdrB64, payB64, sigB64] = jwt.split(".");
  const hdr = JSON.parse(TEXT_DECODER.decode(base64UrlDecode(hdrB64)));
  const pay = JSON.parse(TEXT_DECODER.decode(base64UrlDecode(payB64)));
  assert.deepEqual(hdr, { typ: "JWT", alg: "ES256" });
  assert.deepEqual(pay, {
    aud: "https://fcm.googleapis.com",
    exp: nowSec + 12 * 3600,
    sub: "mailto:admin@pulsemobile.app",
  });

  const sigBytes = base64UrlDecode(sigB64);
  assert.equal(sigBytes.length, 64);
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    vapidKeyPair.publicKey,
    sigBytes,
    TEXT_ENCODER.encode(`${hdrB64}.${payB64}`)
  );
  assert.equal(valid, true);
});

test("Push endpoint host allowlist and subscription validation", () => {
  // Allowed hosts
  assert.ok(validatePushEndpoint("https://fcm.googleapis.com/fcm/send/abc123"));
  assert.ok(validatePushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/xyz"));
  assert.ok(validatePushEndpoint("https://web.push.apple.com/Q123456"));
  assert.ok(validatePushEndpoint("https://us-east.push.apple.com/Q123456"));
  assert.ok(validatePushEndpoint("https://wns2-bl2p.notify.windows.com/w/?token=abc"));

  // Disallowed hosts / schemes
  assert.equal(validatePushEndpoint("http://fcm.googleapis.com/fcm/send/abc"), null);
  assert.equal(validatePushEndpoint("https://evil.example/push/123"), null);
  assert.equal(validatePushEndpoint("https://fcm.googleapis.com.evil.example/push"), null);
  assert.equal(validatePushEndpoint("https://user:pass@fcm.googleapis.com/push"), null);
  assert.equal(validatePushEndpoint("https://fcm.googleapis.com/"), null);
  assert.equal(validatePushEndpoint("https://127.0.0.1/push"), null);

  // Full subscription validation
  const fakePub = new Uint8Array(65);
  fakePub[0] = 0x04;
  const fakeAuth = new Uint8Array(16).fill(0x42);
  const okRes = validateSubscription({
    endpoint: "https://web.push.apple.com/abc123",
    keys: { p256dh: base64UrlEncode(fakePub), auth: base64UrlEncode(fakeAuth) },
  });
  assert.equal(okRes.ok, true);

  const badKey = validateSubscription({
    endpoint: "https://web.push.apple.com/abc123",
    keys: { p256dh: base64UrlEncode(new Uint8Array(32)), auth: base64UrlEncode(fakeAuth) },
  });
  assert.equal(badKey.ok, false);
});

test("CORS origin allowlist allows pulsemobile.app and localhost:3000 only", () => {
  assert.equal(isAllowedOrigin("https://pulsemobile.app"), true);
  assert.equal(isAllowedOrigin("http://localhost:3000"), true);
  assert.equal(isAllowedOrigin("https://evil.example"), false);
  assert.equal(isAllowedOrigin("https://pulsemobile.app.evil.example"), false);

  const hGood = buildCorsHeaders("https://pulsemobile.app");
  assert.equal(hGood.get("Access-Control-Allow-Origin"), "https://pulsemobile.app");
  const hBad = buildCorsHeaders("https://evil.example");
  assert.equal(hBad.get("Access-Control-Allow-Origin"), null);
});
