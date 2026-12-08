/**
 * Decodes a RING-shaped raw transaction and checks the 500 retry.
 * Jest cannot load bitcoinjs-lib here (its valibot build is ESM), so this
 * runs under Node, which can. It still uses the app's txFromHex and
 * acceptMempoolListTx.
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

const bitcoin = require('bitcoinjs-lib');
const { ECPairFactory } = require('ecpair');
const { ecc } = require('../src/crypto/ecc');
const { getBitcoinjsNetwork, getP2fkVersionByte } = require('../src/config/chain');
const { encodePayloadToAddresses } = require('../src/signaling/p2fk');
const { txFromHex, fetchHexWithRetry } = require('../src/signaling/txHex');
const { acceptMempoolListTx } = require('../src/signaling/webrtcPhone');

const ECPair = ECPairFactory(ecc);
bitcoin.initEccLib(ecc);

function buildRing() {
  const network = getBitcoinjsNetwork();
  const sender = ECPair.makeRandom({ network });
  const recipient = ECPair.makeRandom({ network });
  const senderAddress = bitcoin.payments.p2pkh({
    pubkey: Buffer.from(sender.publicKey),
    network,
  }).address;
  const recipientAddress = bitcoin.payments.p2pkh({
    pubkey: Buffer.from(recipient.publicKey),
    network,
  }).address;
  const dataAddresses = encodePayloadToAddresses(Buffer.from('SEC:1:X', 'utf8'), getP2fkVersionByte());
  const tx = new bitcoin.Transaction();
  tx.addInput(Buffer.alloc(32, 0x11), 0);
  // P2PKH scriptSig is a signature push followed by the pubkey push.
  tx.ins[0].script = bitcoin.script.compile([
    Buffer.from('3006020101020101', 'hex'),
    Buffer.from(sender.publicKey),
  ]);
  for (const address of [...dataAddresses, recipientAddress]) {
    tx.addOutput(bitcoin.address.toOutputScript(address, network), 547n);
  }
  return { hex: tx.toHex(), txid: tx.getId(), senderAddress, recipientAddress };
}

function assertRing(decoded, built) {
  assert.strictEqual(decoded.txid, built.txid);
  assert.ok(decoded.vout.some((out) => out.value === 547 && out.scriptpubkey_address === built.recipientAddress));
  assert.strictEqual(decoded.vin[0].prevout.scriptpubkey_address, built.senderAddress);
  assert.strictEqual(decoded.vin[0].vout, 0);
  const accepted = acceptMempoolListTx(decoded, built.recipientAddress);
  assert.ok(accepted, 'expected a RING signal');
  assert.strictEqual(accepted.type, 'RING');
  assert.strictEqual(accepted.dustValue, 547);
  assert.strictEqual(accepted.source, 'mempool-list');
}

const built = buildRing();
assertRing(txFromHex(built.hex, built.txid), built);

(async () => {
  const waits = [];
  let calls = 0;
  const result = await fetchHexWithRetry(async () => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 500, error: 'HTTP 500' };
    return { ok: true, status: 200, tx: txFromHex(built.hex, built.txid) };
  }, {
    delays: [5, 5],
    wait: async (ms) => { waits.push(ms); },
  });
  assert.strictEqual(calls, 2);
  assert.deepStrictEqual(waits, [5]);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.status, 200);
  assertRing(result.tx, built);
  console.log('check-tx-hex ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
