/**
 * RING decode with an extra funding output, plus broadcastRing extraOutputs.
 * Runs under Node like scripts/check-tx-hex.cjs and uses decodeCallSignal.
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
const { txFromHex } = require('../src/signaling/txHex');
const { acceptMempoolListTx, decodeCallSignal } = require('../src/signaling/webrtcPhone');
const {
  findSpendableRingOutputs,
  ringFundingExtraOutputs,
} = require('../src/signaling/ringFunding');

const ECPair = ECPairFactory(ecc);
bitcoin.initEccLib(ecc);

function buildRing({ fundSats = 0, changeSats = 0 } = {}) {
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
  tx.ins[0].script = bitcoin.script.compile([
    Buffer.from('3006020101020101', 'hex'),
    Buffer.from(sender.publicKey),
  ]);
  for (const address of [...dataAddresses, recipientAddress, senderAddress]) {
    tx.addOutput(bitcoin.address.toOutputScript(address, network), 547n);
  }
  const extras = ringFundingExtraOutputs(recipientAddress, fundSats);
  for (const extra of extras) {
    tx.addOutput(bitcoin.address.toOutputScript(extra.address, network), BigInt(extra.value));
  }
  if (changeSats > 548) {
    tx.addOutput(bitcoin.address.toOutputScript(senderAddress, network), BigInt(changeSats));
  }
  return {
    hex: tx.toHex(),
    txid: tx.getId(),
    senderAddress,
    recipientAddress,
    extras,
  };
}

function decodeBuilt(built) {
  const decoded = txFromHex(built.hex, built.txid);
  decoded.hex = built.hex;
  return decoded;
}

const plain = buildRing();
const plainTx = decodeBuilt(plain);
const plainSignal = decodeCallSignal(plainTx, plain.recipientAddress, null);
assert.ok(plainSignal, 'plain RING must decode');
assert.strictEqual(plainSignal.type, 'RING');
assert.strictEqual(plainSignal.dustValue, 547);
assert.ok(plainTx.vout.some((out) => out.value === 547 && out.scriptpubkey_address === plain.recipientAddress));
assert.strictEqual(plainTx.vout.filter((out) => out.value === 547).length, plainTx.vout.length);

const funded = buildRing({ fundSats: 100000 });
assert.deepStrictEqual(funded.extras, [{ address: funded.recipientAddress, value: 100000 }]);
const fundedTx = decodeBuilt(funded);
const dustToRecipient = fundedTx.vout.filter(
  (out) => out.value === 547 && out.scriptpubkey_address === funded.recipientAddress,
);
const fundToRecipient = fundedTx.vout.filter(
  (out) => out.value === 100000 && out.scriptpubkey_address === funded.recipientAddress,
);
assert.strictEqual(dustToRecipient.length, 1, '547 RING dust to recipient must stay intact');
assert.strictEqual(fundToRecipient.length, 1, 'funding output must be a separate >547 payment');
assert.ok(fundedTx.vout.every((out) => out.value === 547 || out.value === 100000));

const fundedSignal = decodeCallSignal(fundedTx, funded.recipientAddress, null);
assert.ok(fundedSignal, 'funded RING must still decode');
assert.strictEqual(fundedSignal.type, 'RING');
assert.strictEqual(fundedSignal.dustValue, 547);
assert.strictEqual(fundedSignal.txid, funded.txid);

const accepted = acceptMempoolListTx(fundedTx, funded.recipientAddress);
assert.ok(accepted, 'mempool-list must accept a funded RING');
assert.strictEqual(accepted.type, 'RING');
assert.strictEqual(accepted.source, 'mempool-list');
assert.strictEqual(accepted.rawTxHex, funded.hex);
assert.deepStrictEqual(accepted.fundingOutputs, [{
  txid: funded.txid,
  vout: fundedTx.vout.findIndex((out) => out.value === 100000 && out.scriptpubkey_address === funded.recipientAddress),
  value: 100000,
}]);
assert.deepStrictEqual(
  findSpendableRingOutputs(fundedTx, funded.recipientAddress),
  accepted.fundingOutputs,
);

const dustOnly = fundedTx.vout.filter((out) => out.value === 547 && out.scriptpubkey_address);
assert.ok(dustOnly.length >= 3, 'P2FK payload still lives in 547-sat outputs');
assert.ok(!dustOnly.some((out) => out.value === 100000));

const network = getBitcoinjsNetwork();
const beRecipient = ECPair.makeRandom({ network });
const beRecipientP2pkh = bitcoin.payments.p2pkh({
  pubkey: Buffer.from(beRecipient.publicKey),
  network,
}).address;
const beRecipientP2wpkh = bitcoin.payments.p2wpkh({
  pubkey: Buffer.from(beRecipient.publicKey),
  network,
}).address;
const beTx = new bitcoin.Transaction();
beTx.addInput(Buffer.alloc(32, 0x22), 0);
const beData = encodePayloadToAddresses(Buffer.from('SEC:1:X', 'utf8'), getP2fkVersionByte());
for (const address of [...beData, beRecipientP2pkh]) {
  beTx.addOutput(bitcoin.address.toOutputScript(address, network), 547n);
}
beTx.addOutput(bitcoin.address.toOutputScript(beRecipientP2wpkh, network), 100000n);
const beHex = beTx.toHex();
const beDecoded = txFromHex(beHex, beTx.getId());
beDecoded.hex = beHex;
assert.ok(decodeCallSignal(beDecoded, beRecipientP2pkh, null), 'RING still decodes when funding pays be1q');
const beFunding = findSpendableRingOutputs(beDecoded, beRecipientP2pkh);
assert.strictEqual(beFunding.length, 1, 'be1q funding output must match the 1 address key');
assert.strictEqual(beFunding[0].value, 100000);
assert.deepStrictEqual(findSpendableRingOutputs(beDecoded, beRecipientP2wpkh), beFunding);

const changeBack = buildRing({ fundSats: 100000, changeSats: 75000000 });
const changeDecoded = decodeBuilt(changeBack);
assert.ok(
  decodeCallSignal(changeDecoded, changeBack.recipientAddress, null),
  'RING still decodes when leftover change returns to the sender published address',
);
assert.strictEqual(
  changeDecoded.vout.filter((out) => out.scriptpubkey_address === changeBack.senderAddress).length,
  2,
  'sender keeps the 547 dust output and a separate change output',
);
assert.ok(acceptMempoolListTx(changeDecoded, changeBack.recipientAddress), 'mempool-list accepts same-address change');

console.log('check-ring-funding ok');
