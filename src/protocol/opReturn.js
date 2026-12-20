/**
 * OP_RETURN record framing for Pulse public profiles (PLSP) and encrypted
 * contacts backups (PLSB).
 *
 * Elektron v4.0.6 inherits Core v30 datacarrier rules:
 *   MAX_OP_RETURN_RELAY = 100,000 bytes shared across OP_RETURN outputs
 *   max 520 bytes per script push
 *   multiple OP_RETURN outputs allowed
 *   0-lepton output value, excluded from the UTXO set
 *
 * Payloads larger than 520 bytes are split into successive pushes using
 * direct 0x01..0x4b, OP_PUSHDATA1 (0x4c), and OP_PUSHDATA2 (0x4d).
 */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';

export const MAX_OP_RETURN_RELAY = 100000;
export const MAX_SCRIPT_PUSH = 520;
export const MAX_SCRIPT_SIZE = 10000;
export const RECORD_VERSION = 0x01;
export const MAGIC_PLSP = Buffer.from('PLSP', 'ascii');
export const MAGIC_PLSB = Buffer.from('PLSB', 'ascii');

const OP_RETURN = 0x6a;
const OP_PUSHDATA1 = 0x4c;
const OP_PUSHDATA2 = 0x4d;
const OP_PUSHDATA4 = 0x4e;

function asBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === 'string') {
    const hex = value.trim().replace(/^0x/, '');
    if (/^[0-9a-fA-F]*$/.test(hex) && hex.length % 2 === 0) return Buffer.from(hex, 'hex');
  }
  return null;
}

/** Encode one data push with the Bitcoin script push opcodes. */
export function encodePush(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const len = buf.length;
  if (len > MAX_SCRIPT_PUSH) {
    throw new Error(`OP_RETURN push is ${len} bytes; max is ${MAX_SCRIPT_PUSH}`);
  }
  if (len === 0) return Buffer.from([0x00]);
  if (len <= 75) return Buffer.concat([Buffer.from([len]), buf]);
  if (len <= 255) return Buffer.concat([Buffer.from([OP_PUSHDATA1, len]), buf]);
  const header = Buffer.alloc(3);
  header[0] = OP_PUSHDATA2;
  header.writeUInt16LE(len, 1);
  return Buffer.concat([header, buf]);
}

function readPush(script, offset) {
  if (offset >= script.length) return null;
  const opcode = script[offset];
  if (opcode >= 0x01 && opcode <= 0x4b) {
    const start = offset + 1;
    const end = start + opcode;
    if (end > script.length) return null;
    return { data: script.subarray(start, end), next: end };
  }
  if (opcode === OP_PUSHDATA1) {
    if (offset + 2 > script.length) return null;
    const len = script[offset + 1];
    const start = offset + 2;
    const end = start + len;
    if (end > script.length) return null;
    return { data: script.subarray(start, end), next: end };
  }
  if (opcode === OP_PUSHDATA2) {
    if (offset + 3 > script.length) return null;
    const len = script.readUInt16LE(offset + 1);
    const start = offset + 3;
    const end = start + len;
    if (end > script.length) return null;
    return { data: script.subarray(start, end), next: end };
  }
  if (opcode === OP_PUSHDATA4) {
    if (offset + 5 > script.length) return null;
    const len = script.readUInt32LE(offset + 1);
    const start = offset + 5;
    const end = start + len;
    if (end > script.length) return null;
    return { data: script.subarray(start, end), next: end };
  }
  if (opcode === 0x00) return { data: Buffer.alloc(0), next: offset + 1 };
  return null;
}

/** Split a payload into pushes of at most 520 bytes. */
export function splitPayloadPushes(payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  if (buf.length === 0) return [Buffer.alloc(0)];
  const chunks = [];
  for (let i = 0; i < buf.length; i += MAX_SCRIPT_PUSH) {
    chunks.push(buf.subarray(i, Math.min(i + MAX_SCRIPT_PUSH, buf.length)));
  }
  return chunks;
}

function compileOpReturnScript(chunks) {
  const parts = [Buffer.from([OP_RETURN])];
  for (const chunk of chunks) parts.push(encodePush(chunk));
  return Buffer.concat(parts);
}

/**
 * Encode a payload as one or more OP_RETURN scripts.
 * Each script stays within MAX_SCRIPT_SIZE; the combined size stays under
 * MAX_OP_RETURN_RELAY.
 */
export function encodeOpReturnScripts(payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  if (buf.length > MAX_OP_RETURN_RELAY) {
    throw new Error(`OP_RETURN payload is ${buf.length} bytes; max datacarrier is ${MAX_OP_RETURN_RELAY}`);
  }
  const pushes = splitPayloadPushes(buf);
  const scripts = [];
  let current = [];
  let currentSize = 1; // OP_RETURN
  for (const push of pushes) {
    const encoded = encodePush(push);
    if (current.length && currentSize + encoded.length > MAX_SCRIPT_SIZE) {
      scripts.push(compileOpReturnScript(current));
      current = [];
      currentSize = 1;
    }
    current.push(push);
    currentSize += encoded.length;
  }
  if (current.length) scripts.push(compileOpReturnScript(current));
  const total = scripts.reduce((sum, script) => sum + script.length, 0);
  if (total > MAX_OP_RETURN_RELAY) {
    throw new Error(`OP_RETURN scripts total ${total} bytes; max datacarrier is ${MAX_OP_RETURN_RELAY}`);
  }
  return scripts;
}

/** Decode one OP_RETURN script into concatenated push bytes, or null. */
export function decodeOpReturnScript(script) {
  const buf = asBuffer(script);
  if (!buf || buf.length < 1 || buf[0] !== OP_RETURN) return null;
  const chunks = [];
  let offset = 1;
  while (offset < buf.length) {
    const pushed = readPush(buf, offset);
    if (!pushed) return null;
    if (pushed.data.length > MAX_SCRIPT_PUSH) return null;
    chunks.push(pushed.data);
    offset = pushed.next;
  }
  return Buffer.concat(chunks);
}

function outputScriptHex(out) {
  if (!out) return null;
  if (out.scriptpubkey) return out.scriptpubkey;
  if (out.script) {
    const buf = asBuffer(out.script);
    return buf ? buf.toString('hex') : null;
  }
  return null;
}

function outputValue(out) {
  if (!out) return null;
  if (typeof out.value === 'bigint') return Number(out.value);
  return Number(out.value);
}

/**
 * Collect concatenated OP_RETURN payload bytes from a transaction's outputs.
 * Accepts explorer vout rows or bitcoinjs-style outs.
 */
export function extractOpReturnPayload(tx) {
  const outs = tx?.vout || tx?.outs || [];
  const parts = [];
  for (const out of outs) {
    const value = outputValue(out);
    if (value !== 0) continue;
    const scriptHex = outputScriptHex(out);
    if (!scriptHex) continue;
    const decoded = decodeOpReturnScript(scriptHex);
    if (decoded && decoded.length) parts.push(decoded);
  }
  if (!parts.length) return null;
  return Buffer.concat(parts);
}

export function wrapRecord(magic, body) {
  const magicBuf = Buffer.isBuffer(magic) ? magic : Buffer.from(magic, 'ascii');
  const bodyBuf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  return Buffer.concat([magicBuf, Buffer.from([RECORD_VERSION]), bodyBuf]);
}

export function unwrapRecord(payload, magic) {
  const buf = asBuffer(payload);
  const magicBuf = Buffer.isBuffer(magic) ? magic : Buffer.from(magic, 'ascii');
  if (!buf || buf.length < 5) return null;
  if (!buf.subarray(0, 4).equals(magicBuf)) return null;
  if (buf[4] !== RECORD_VERSION) return null;
  return buf.subarray(5);
}

export function recordMagic(payload) {
  const buf = asBuffer(payload);
  if (!buf || buf.length < 5) return null;
  if (buf[4] !== RECORD_VERSION) return null;
  const magic = buf.subarray(0, 4).toString('ascii');
  if (magic === 'PLSP' || magic === 'PLSB') return magic;
  return null;
}

export function isOpReturnOutput(out) {
  const value = outputValue(out);
  if (value !== 0) return false;
  const scriptHex = outputScriptHex(out);
  const buf = asBuffer(scriptHex);
  return !!(buf && buf.length >= 1 && buf[0] === OP_RETURN);
}

/** True when a decoded bitcoinjs script starts with OP_RETURN. */
export function scriptIsOpReturn(script) {
  const buf = asBuffer(script);
  if (!buf) return false;
  try {
    const chunks = bitcoin.script.decompile(buf);
    return !!(chunks && chunks[0] === bitcoin.opcodes.OP_RETURN);
  } catch {
    return buf[0] === OP_RETURN;
  }
}
