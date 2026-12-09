/**
 * P2FK payload encoding used by Pulse Mobile call signaling.
 *
 * Extracted from Cthulhu frontend/src/utils/p2fk.js. Only the functions the
 * phone path needs are kept (payload address encoding, Bitcoin-style message
 * signature inside the encrypted envelope, private-message transaction
 * assembly, signature stripping, PKX/PKY derivation). Marketplace, profile,
 * poll, and object builders were not copied.
 *
 * The signed-message prefix remains "Bitcoin Signed Message" because that is
 * the P2FK application-layer format. Elektron does not consensus-verify it.
 * Address version bytes and the bitcoinjs network come from src/config/chain.js.
 */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork, getP2fkVersionByte } from '../config/chain';

const ECPair = ECPairFactory(ecc);
bitcoin.initEccLib(ecc);

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function cleanWIF(wif) { return wif.split('').filter(c => BASE58.includes(c)).join(''); }

function parseWIF(wif, targetNetwork) {
  const parsed = ECPair.fromWIF(cleanWIF(wif), [targetNetwork, bitcoin.networks.bitcoin, bitcoin.networks.testnet]);
  return ECPair.fromPrivateKey(parsed.privateKey, { network: targetNetwork, compressed: parsed.compressed });
}

const DELIMITERS = ['/', ':', '*', '?', '<', '>', '|'];

function randomDelimiter() {
  return DELIMITERS[Math.floor(Math.random() * DELIMITERS.length)];
}

/**
 * Encode a payload into P2FK addresses.
 * Accepts a Buffer (binary-safe) or a string (converted to UTF-8).
 * Splits into 20-byte chunks, pads with '#', prepends version byte, Base58Check encodes.
 */
export function encodePayloadToAddresses(payload, versionByte = 111) {
  const inputBytes = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf-8');
  const addresses = [];

  for (let i = 0; i < inputBytes.length; i += 20) {
    let chunk = inputBytes.slice(i, i + 20);
    if (chunk.length < 20) {
      const pad = Buffer.alloc(20 - chunk.length, 0x23); // '#' padding
      chunk = Buffer.concat([chunk, pad]);
    }
    const address = bitcoin.address.toBase58Check(chunk, versionByte);
    addresses.push(address);
  }
  return addresses;
}

/**
 * Bitcoin message signing (matches Bitcoin Core's signmessage format).
 * Uses recoverable ECDSA via @noble/secp256k1.
 */
export function bitcoinMessageSign(wif, message, network) {
  const keyPair = parseWIF(wif, network);
  const msgBytes = Buffer.from(message, 'utf-8');

  // Bitcoin Signed Message format
  const prefix = Buffer.from('\x18Bitcoin Signed Message:\n', 'binary');
  const msgLen = compactSize(msgBytes.length);
  const toHash = Buffer.concat([prefix, msgLen, msgBytes]);
  const msgHash = bitcoin.crypto.hash256(toHash); // double SHA256

  // Sign with recoverable ECDSA
  const { signature, recoveryId } = ecc.signRecoverable(msgHash, keyPair.privateKey);

  // Bitcoin format: flag (1 byte) + signature (64 bytes)
  const compressed = keyPair.compressed !== false;
  const flag = (compressed ? 31 : 27) + recoveryId;
  const bitcoinSig = Buffer.concat([Buffer.from([flag]), Buffer.from(signature)]);

  return bitcoinSig.toString('base64');
}

/** Encode an integer as a Bitcoin compact size (varint). */
function compactSize(n) {
  if (n < 253) return Buffer.from([n]);
  if (n <= 0xffff) {
    const buf = Buffer.alloc(3);
    buf[0] = 253;
    buf.writeUInt16LE(n, 1);
    return buf;
  }
  const buf = Buffer.alloc(5);
  buf[0] = 254;
  buf.writeUInt32LE(n, 1);
  return buf;
}

/**
 * Build a signed P2FK payload.
 * Accepts a Buffer (binary-safe) or a string (converted to UTF-8).
 * Returns a Buffer: SIG<d>88<d><signature> concatenated with the payload bytes.
 */
export function buildSignedPayload(payload, wif, network) {
  const payloadBuf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf-8');
  // bitcoin.crypto.sha256 returns Uint8Array, must wrap in Buffer for .toString('hex')
  const hashHex = Buffer.from(bitcoin.crypto.sha256(payloadBuf)).toString('hex').toUpperCase();
  const signature = bitcoinMessageSign(wif, hashHex, network);

  const d1 = randomDelimiter();
  const d2 = randomDelimiter();
  // Match SUP format exactly: SIG<d1>88<d2><signature><payload>
  // The signature is always 88 chars (base64 Bitcoin message signature).
  // NO extra delimiter/length wrapper between signature and payload —
  // Root.cs parser uses the FIRST <delim><digits> match after SIG to determine
  // the fileName (e.g. "BUY", "GIV", "OBJ"). An extra wrapper would set
  // fileName="" causing the content to be saved as "MSG" instead.
  const prefix = Buffer.from(`SIG${d1}88${d2}${signature}`);
  return Buffer.concat([prefix, payloadBuf]);
}

/**
 * @param {string} pkx - Recipient's PKX hex (from profile)
 * @param {string} pky - Recipient's PKY hex (from profile)
 * @param {string} networkName - 'btc-testnet' or 'btc-mainnet'
 * @returns {Promise<{addresses, senderAddress, network, taxInsertIndex}>}
 */
export async function buildPrivateMessageTransaction(wif, message, recipientAddress, pkx, pky, networkName = 'elektron', options = {}) {
  const { eciesEncrypt, publicKeyFromPKXY } = await import('../crypto/ecies');

  const network = getBitcoinjsNetwork();
  const versionByte = getP2fkVersionByte();
  void networkName;

  const keyPair = parseWIF(wif, network);
  const { address: senderAddress } = bitcoin.payments.p2pkh({ pubkey: keyPair.publicKey, network });

  // Step 1: Build the salted message (same as regular posts)
  const salt = options.salt != null
    ? options.salt
    : -Math.abs(Math.floor(Math.random() * 99999));
  const saltedMessage = `${message}<<${salt}>>`;

  // Step 2: Sign the salted message — SIG goes INSIDE the encrypted envelope
  // After decryption, recipient sees: SIG<d>88<d><base64_signature><saltedMessage>
  const signedInner = buildSignedPayload(saltedMessage, wif, network);

  // Step 3: Encrypt the SIGNED payload with the recipient's public key (ECIES)
  const recipientPubKey = publicKeyFromPKXY(pkx, pky);
  const encryptedBytes = await eciesEncrypt(recipientPubKey, signedInner);

  // Step 4: Wrap as SEC format — this is the ONLY thing visible on-chain
  // On-chain: SEC<sep><byteLength><sep><encrypted_blob> — NO outer SIG
  const separators = [92, 47, 58, 42, 63, 34, 60, 62, 124];
  const sep1 = separators[Math.floor(Math.random() * separators.length)];
  const sep2 = separators[Math.floor(Math.random() * separators.length)];
  const secPayload = Buffer.concat([
    Buffer.from('SEC'),
    Buffer.from([sep1]),
    Buffer.from(encryptedBytes.length.toString()),
    Buffer.from([sep2]),
    Buffer.from(encryptedBytes),
  ]);

  // Step 5: Encode SEC directly into P2FK addresses — NO outer signature
  const encodedAddresses = encodePayloadToAddresses(secPayload, versionByte);

  // Keywords: recipient address comes before sender
  if (!encodedAddresses.includes(recipientAddress)) {
    encodedAddresses.push(recipientAddress);
  }

  // Tax insert point: after data+recipient, before sender
  const taxInsertIndex = encodedAddresses.length;

  // Sender MUST be LAST dust output (P2FK protocol requirement for UTXO routing)
  const idx = encodedAddresses.indexOf(senderAddress);
  if (idx !== -1) encodedAddresses.splice(idx, 1);
  encodedAddresses.push(senderAddress);

  return { addresses: encodedAddresses, senderAddress, network: networkName, taxInsertIndex };
}

/**
 * Strip the SIG prefix from a decrypted private message payload.
 *
 * Handles both formats:
 *  - Correct (SUP-compatible): SIG<d>88<d><88_char_base64_sig><message>
 *  - Legacy (broken pre-fix): SIG<d>88<d><88_char_base64_sig><d><len><d><message>
 *
 * Returns just the message bytes after stripping signature + any legacy delimiters.
 *
 * @param {Uint8Array|Buffer} plainBytes — decrypted inner payload
 * @returns {Uint8Array} — message bytes with SIG prefix stripped
 */
export function stripSigPrefix(plainBytes) {
  const bytes = plainBytes instanceof Uint8Array ? plainBytes : new Uint8Array(plainBytes);

  // Check for SIG prefix (0x53=S, 0x49=I, 0x47=G)
  if (bytes.length < 6 || bytes[0] !== 0x53 || bytes[1] !== 0x49 || bytes[2] !== 0x47) {
    return bytes; // No SIG prefix — return as-is (backwards compat with old format)
  }

  // SIG<d1>88<d2><88_chars_signature>...
  // d1 is at index 3, "88" at index 4-5, d2 at index 6, signature starts at index 7
  const sigStart = 7;
  const sigEnd = sigStart + 88;

  if (bytes.length <= sigEnd) {
    return bytes; // Malformed — too short, return as-is
  }

  let msgStart = sigEnd;

  // Check for delimiter-wrapped byte length: <d3><digits><d4><message>
  // Only advance past delimiters if actual DIGITS follow the first separator.
  // Without digits, the "separator" byte is actually part of the message itself.
  const afterSig = bytes[msgStart];
  if (afterSig && _isP2fkSeparator(afterSig)) {
    let i = msgStart + 1; // tentatively skip d3
    let hasDigits = false;
    while (i < bytes.length && bytes[i] >= 0x30 && bytes[i] <= 0x39) {
      i++;
      hasDigits = true;
    }
    if (hasDigits) {
      // Found digits → this IS the delimiter-wrapped format: {d3}{len}{d4}
      if (i < bytes.length && _isP2fkSeparator(bytes[i])) i++; // skip d4
      msgStart = i;
    }
    // No digits after the "separator" → it's part of the message, don't advance
  }

  return bytes.slice(msgStart);
}

/**
 * Split a decrypted P2FK body into the 88-character signature and the
 * exact bytes that were signed. Returns null when there is no SIG prefix.
 * stripSigPrefix is unchanged for older callers.
 */
export function splitSignedPayload(plainBytes) {
  const bytes = plainBytes instanceof Uint8Array ? plainBytes : new Uint8Array(plainBytes);
  if (bytes.length < 6 || bytes[0] !== 0x53 || bytes[1] !== 0x49 || bytes[2] !== 0x47) return null;
  const sigStart = 7;
  const sigEnd = sigStart + 88;
  if (bytes.length <= sigEnd) return null;
  const signature = Buffer.from(bytes.slice(sigStart, sigEnd)).toString('utf8');
  return { signature, messageBytes: stripSigPrefix(bytes) };
}

/**
 * Recover the signaling identity that signed this payload.
 * buildSignedPayload signs the uppercase hex of SHA256(payload), using
 * Bitcoin's signed-message hash. The recovered address is the P2PKH of
 * that key, which is the identity address, not the change address that
 * may have paid the fee.
 */
export function recoverSignedPayload(messageBytes, signatureB64) {
  const sigBuf = Buffer.from(String(signatureB64 || ''), 'base64');
  if (sigBuf.length !== 65) return null;
  const flag = sigBuf[0];
  let compressed = false;
  let recoveryId;
  if (flag >= 31 && flag <= 34) {
    compressed = true;
    recoveryId = flag - 31;
  } else if (flag >= 27 && flag <= 30) {
    recoveryId = flag - 27;
  } else return null;
  const payloadBuf = Buffer.isBuffer(messageBytes) ? messageBytes : Buffer.from(messageBytes);
  const hashHex = Buffer.from(bitcoin.crypto.sha256(payloadBuf)).toString('hex').toUpperCase();
  const msgBytes = Buffer.from(hashHex, 'utf-8');
  const prefix = Buffer.from('\x18Bitcoin Signed Message:\n', 'binary');
  const toHash = Buffer.concat([prefix, compactSize(msgBytes.length), msgBytes]);
  const msgHash = bitcoin.crypto.hash256(toHash);
  const pub = ecc.recover(msgHash, sigBuf.subarray(1), recoveryId, compressed);
  if (!pub) return null;
  const network = getBitcoinjsNetwork();
  const pubkey = Buffer.from(pub);
  const address = bitcoin.payments.p2pkh({ pubkey, network }).address || null;
  if (!address) return null;
  const uncompressed = Buffer.from(ecc.pointCompress(pubkey, false));
  return {
    address,
    pkx: uncompressed.subarray(1, 33).toString('hex'),
    pky: uncompressed.subarray(33, 65).toString('hex'),
  };
}

// P2FK separator characters: \ / : * ? " < > |
function _isP2fkSeparator(byte) {
  return [92, 47, 58, 42, 63, 34, 60, 62, 124].includes(byte);
}

/**
 * Derive PKX/PKY hex strings from a WIF private key.
 */
export function derivePKXPKY(wif, network = 'elektron') {
  void network;
  const libNetwork = getBitcoinjsNetwork();
  const keyPair = parseWIF(wif, libNetwork);
  const uncompressedPubKey = Buffer.from(ecc.pointCompress(keyPair.publicKey, false));
  const pkx = uncompressedPubKey.slice(1, 33).toString('hex');
  const pky = uncompressedPubKey.slice(33, 65).toString('hex');
  return { pkx, pky };
}

