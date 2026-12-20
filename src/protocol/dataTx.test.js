/** @jest-environment node */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';
import { addressesFromWif } from '../signaling/addressFormat';
import { encodeProfilePayload, signProfileRecord } from './profile';
import { encryptContactsBackup } from './contactsBackup';
import { buildBackupTx, buildProfileTx, buildSignedOpReturnTx } from './dataTx';
import { webcrypto } from 'crypto';

if (!global.crypto) global.crypto = webcrypto;

bitcoin.initEccLib(ecc);
const ECPair = ECPairFactory(ecc);
const WIF = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';

function fundingUtxo(address, value, fill) {
  const network = getBitcoinjsNetwork();
  const prev = new bitcoin.Transaction();
  prev.version = 2;
  prev.addInput(Buffer.alloc(32, fill), 0);
  prev.addOutput(bitcoin.address.toOutputScript(address, network), BigInt(value));
  return {
    txid: prev.getId(),
    vout: 0,
    value,
    address,
    rawTxHex: prev.toHex(),
  };
}

function inspect(txHex, published) {
  const network = getBitcoinjsNetwork();
  const tx = bitcoin.Transaction.fromHex(txHex);
  const outs = tx.outs.map((out) => {
    let address = null;
    try { address = bitcoin.address.fromOutputScript(out.script, network); } catch { address = null; }
    return { value: Number(out.value), address, script: Buffer.from(out.script) };
  });
  return { tx, outs, published };
}

test('a be1q self-spend profile tx pays 0-lepton OP_RETURN and change off RING/ANSW markers', () => {
  const forms = addressesFromWif(WIF);
  const key = ECPair.fromWIF(WIF, getBitcoinjsNetwork());
  const record = signProfileRecord({
    address: forms.p2wpkh,
    pubkey: Buffer.from(key.publicKey).toString('hex'),
    name: 'Ada',
    seq: 1,
    timestamp: 1700000000,
  }, Buffer.from(key.privateKey));
  const built = buildProfileTx({
    wif: WIF,
    payload: encodeProfilePayload(record),
    utxos: [fundingUtxo(forms.p2wpkh, 80000, 9)],
    publishedAddress: forms.p2wpkh,
    feeRate: 3,
  });
  const { tx, outs } = inspect(built.txHex, forms.p2wpkh);
  expect(tx.ins[0].script.length).toBe(0);
  expect(tx.ins[0].witness).toHaveLength(2);
  const opreturn = outs.filter((out) => out.script[0] === 0x6a);
  expect(opreturn.length).toBeGreaterThan(0);
  for (const out of opreturn) expect(out.value).toBe(0);
  const change = outs.find((out) => out.address === forms.p2wpkh);
  expect(change).toBeTruthy();
  expect([546, 547, 548]).not.toContain(change.value);
  expect(outs.every((out) => out.value !== 547 && out.value !== 548)).toBe(true);
  // RING/ANSW detection keys off 547/548 dust. A 0-lepton OP_RETURN plus
  // unmarked change cannot be classified as either signal.
  expect(outs.some((out) => out.value === 547 || out.value === 548)).toBe(false);
});

test('a 1... self-spend backup tx signs P2PKH and returns change to the published address', async () => {
  const forms = addressesFromWif(WIF);
  const key = ECPair.fromWIF(WIF, getBitcoinjsNetwork());
  const encrypted = await encryptContactsBackup({
    privateKey: Buffer.from(key.privateKey),
    address: forms.p2pkh,
    seq: 1,
    contacts: [{ name: 'Ada', address: forms.p2pkh, pkx: 'aa'.repeat(32), pky: 'bb'.repeat(32) }],
  });
  const built = buildBackupTx({
    wif: WIF,
    payload: encrypted.payload,
    utxos: [fundingUtxo(forms.p2pkh, 90000, 4)],
    publishedAddress: forms.p2pkh,
  });
  const { tx, outs } = inspect(built.txHex, forms.p2pkh);
  expect(tx.ins[0].script.length).toBeGreaterThan(0);
  expect(outs.some((out) => out.script[0] === 0x6a && out.value === 0)).toBe(true);
  const change = outs.find((out) => out.address === forms.p2pkh);
  expect(change.value).toBeGreaterThan(548);
  expect(outs.every((out) => ![546, 547, 548].includes(out.value))).toBe(true);
});

test('insufficient funds reports need and have without building a tx', () => {
  const forms = addressesFromWif(WIF);
  expect(() => buildSignedOpReturnTx({
    wif: WIF,
    payload: Buffer.from('PLSP\x01{}'),
    utxos: [fundingUtxo(forms.p2wpkh, 200, 1)],
    publishedAddress: forms.p2wpkh,
  })).toThrow(/Insufficient funds: need ~/);
});
