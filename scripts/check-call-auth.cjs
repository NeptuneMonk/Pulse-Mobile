/**
 * Signature recovery needs bitcoinjs-lib, which Jest cannot parse.
 * This checks that the key which signed a call payload is the key recovered,
 * and that a second key does not match.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const babel = require('@babel/core');

const srcRoot = path.resolve(__dirname, '../src');
const compileJs = Module._extensions['.js'];
Module._extensions['.js'] = function compileSrc(module, filename) {
  if (!filename.startsWith(srcRoot)) return compileJs(module, filename);
  const source = fs.readFileSync(filename, 'utf8');
  const out = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    filename,
    sourceType: 'module',
    plugins: ['@babel/plugin-transform-modules-commonjs'],
  });
  module._compile(out.code, filename);
};

const { getBitcoinjsNetwork } = require('../src/config/chain');
const { generateNewWallet } = require('../src/signaling/txBuilder');
const { buildSignedPayload, derivePKXPKY, recoverSignedPayload, splitSignedPayload } = require('../src/signaling/p2fk');
const { judgeCall, createSeenCalls, readCallId, timestampFromSalt, callStamp } = require('../src/signaling/callAuth');
const { estimateCallSats } = require('../src/signaling/signalCost');

const network = getBitcoinjsNetwork();
const alice = generateNewWallet();
const bob = generateNewWallet();
const now = Date.now();
const message = Buffer.from(`RING:${alice.address}|aa|bb|v=0\na=pulse-call:abc${'<<'}${callStamp(now)}>>`);
const signed = buildSignedPayload(message, alice.wif, network);
const parts = splitSignedPayload(signed);
const signer = recoverSignedPayload(parts.messageBytes, parts.signature);
const aliceKey = derivePKXPKY(alice.wif);
assert.strictEqual(signer.address, alice.address);
assert.strictEqual(signer.pkx, aliceKey.pkx);
assert.strictEqual(signer.pky, aliceKey.pky);
assert.notStrictEqual(signer.address, bob.address);
assert.strictEqual(readCallId('v=0\r\na=pulse-call:abc\r\n'), 'abc');
assert.strictEqual(timestampFromSalt(callStamp(now)), Math.floor(now / 1000) * 1000);

const seen = createSeenCalls();
const valid = judgeCall({
  kind: 'RING',
  signaturePresent: true,
  signatureValid: true,
  signerAddress: signer.address,
  claimedAddress: alice.address,
  claimedPkx: signer.pkx,
  claimedPky: signer.pky,
  signerPkx: signer.pkx,
  signerPky: signer.pky,
  timestampMs: Math.floor(now / 1000) * 1000,
  callId: null,
  expectedCallId: null,
  dialedAddress: null,
  payloadHash: 'live',
  now,
  seen,
});
assert.strictEqual(valid.ok, true);

const saltGrowth = '<<-1733700000>>'.length - '<<-99999>>'.length;
const answerMark = `\na=pulse-call:${'a'.repeat(64)}`.length;
const video = 2505;
const audio = 807;
const cost = {
  saltGrowth,
  answerMark,
  videoRing: {
    before: estimateCallSats('x'.repeat(video), 'RING').need,
    after: estimateCallSats('x'.repeat(video + saltGrowth), 'RING').need,
  },
  audioRing: {
    before: estimateCallSats('x'.repeat(audio), 'RING').need,
    after: estimateCallSats('x'.repeat(audio + saltGrowth), 'RING').need,
  },
  videoAnswer: {
    before: estimateCallSats('x'.repeat(2496), 'ANSW').need,
    after: estimateCallSats('x'.repeat(2496 + saltGrowth + answerMark), 'ANSW').need,
  },
  audioAnswer: {
    before: estimateCallSats('x'.repeat(807), 'ANSW').need,
    after: estimateCallSats('x'.repeat(807 + saltGrowth + answerMark), 'ANSW').need,
  },
};
console.log(JSON.stringify({ result: 'pass', signer: signer.address, cost }));
