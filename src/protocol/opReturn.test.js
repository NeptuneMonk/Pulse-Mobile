/** @jest-environment node */
import { Buffer } from 'buffer';
import {
  MAX_SCRIPT_PUSH,
  decodeOpReturnScript,
  encodeOpReturnScripts,
  encodePush,
  extractOpReturnPayload,
  recordMagic,
  splitPayloadPushes,
  unwrapRecord,
  wrapRecord,
  MAGIC_PLSP,
  MAGIC_PLSB,
} from './opReturn';

function payloadOfSize(size, fill = 0x61) {
  return Buffer.alloc(size, fill);
}

test('direct, PUSHDATA1, and PUSHDATA2 opcodes encode the documented lengths', () => {
  expect(encodePush(Buffer.alloc(5, 1))[0]).toBe(5);
  expect(encodePush(Buffer.alloc(75, 1))[0]).toBe(75);
  const pushdata1 = encodePush(Buffer.alloc(76, 1));
  expect(pushdata1[0]).toBe(0x4c);
  expect(pushdata1[1]).toBe(76);
  const pushdata2 = encodePush(Buffer.alloc(256, 1));
  expect(pushdata2[0]).toBe(0x4d);
  expect(pushdata2.readUInt16LE(1)).toBe(256);
  const maxPush = encodePush(Buffer.alloc(MAX_SCRIPT_PUSH, 1));
  expect(maxPush[0]).toBe(0x4d);
  expect(maxPush.readUInt16LE(1)).toBe(MAX_SCRIPT_PUSH);
});

test('a ~300 B profile payload round-trips through multi-push OP_RETURN', () => {
  const body = payloadOfSize(295, 0x70);
  const wrapped = wrapRecord(MAGIC_PLSP, body);
  expect(wrapped.length).toBeGreaterThanOrEqual(300);
  const scripts = encodeOpReturnScripts(wrapped);
  expect(scripts).toHaveLength(1);
  expect(scripts[0][0]).toBe(0x6a);
  const decoded = decodeOpReturnScript(scripts[0]);
  expect(decoded.equals(wrapped)).toBe(true);
  expect(recordMagic(decoded)).toBe('PLSP');
  expect(unwrapRecord(decoded, MAGIC_PLSP).equals(body)).toBe(true);
});

test('a ~6.5 KB 50-contact backup splits into <=520-byte pushes and round-trips', () => {
  const body = payloadOfSize(6500, 0x62);
  const wrapped = wrapRecord(MAGIC_PLSB, body);
  expect(wrapped.length).toBeGreaterThan(6500);
  const pushes = splitPayloadPushes(wrapped);
  expect(pushes.length).toBeGreaterThan(1);
  for (const push of pushes) expect(push.length).toBeLessThanOrEqual(MAX_SCRIPT_PUSH);
  const scripts = encodeOpReturnScripts(wrapped);
  const decoded = Buffer.concat(scripts.map((script) => decodeOpReturnScript(script)));
  expect(decoded.equals(wrapped)).toBe(true);
  expect(recordMagic(decoded)).toBe('PLSB');
});

test('extractOpReturnPayload concatenates every 0-value OP_RETURN output', () => {
  const payload = wrapRecord(MAGIC_PLSP, payloadOfSize(40, 0x61));
  const scripts = encodeOpReturnScripts(payload);
  const tx = {
    vout: [
      { value: 12000, scriptpubkey: '0014' + '11'.repeat(20) },
      ...scripts.map((script) => ({ value: 0, scriptpubkey: script.toString('hex') })),
    ],
  };
  expect(extractOpReturnPayload(tx).equals(payload)).toBe(true);
});

test('a payload over 520 bytes uses OP_PUSHDATA2 for the long chunk', () => {
  const payload = payloadOfSize(600, 0x63);
  const [script] = encodeOpReturnScripts(payload);
  expect(script.includes(Buffer.from([0x4d, 0x08, 0x02]))).toBe(true);
  expect(decodeOpReturnScript(script).equals(payload)).toBe(true);
});
