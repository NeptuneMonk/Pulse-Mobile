/** @jest-environment node */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';

bitcoin.initEccLib(ecc);
const ECPair = ECPairFactory(ecc);

/**
 * txBuilder spends a synthetic UTXO by putting rawTxHex in nonWitnessUtxo and
 * signing with the source key. That path must work for both P2PKH and P2WPKH
 * funding outputs.
 */
function spendSynthetic(prev, key, network) {
  const synthetic = {
    txid: prev.getId(),
    vout: 0,
    value: Number(prev.outs[0].value),
    source: 'main',
    rawTxHex: prev.toHex(),
  };
  const psbt = new bitcoin.Psbt({ network });
  psbt.addInput({
    hash: synthetic.txid,
    index: synthetic.vout,
    nonWitnessUtxo: Buffer.from(synthetic.rawTxHex, 'hex'),
    sequence: 0xfffffffd,
  });
  psbt.addOutput({
    address: bitcoin.payments.p2pkh({ pubkey: key.publicKey, network }).address,
    value: 20000n,
  });
  psbt.signInput(0, key);
  psbt.finalizeAllInputs();
  return psbt.extractTransaction();
}

test('txBuilder-style signing spends a P2PKH synthetic funding UTXO', () => {
  const network = getBitcoinjsNetwork();
  const key = ECPair.fromWIF('KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH', network);
  const legacyAddress = bitcoin.payments.p2pkh({ pubkey: key.publicKey, network }).address;
  const prev = new bitcoin.Transaction();
  prev.version = 2;
  prev.addInput(Buffer.alloc(32, 9), 1);
  prev.addOutput(bitcoin.address.toOutputScript(legacyAddress, network), 100000n);
  const tx = spendSynthetic(prev, key, network);
  expect(tx.ins[0].script.length).toBeGreaterThan(0);
  expect(tx.ins[0].witness).toHaveLength(0);
});

test('txBuilder-style signing spends a P2WPKH be1q synthetic funding UTXO', () => {
  const network = getBitcoinjsNetwork();
  const key = ECPair.fromWIF('KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH', network);
  const witnessAddress = bitcoin.payments.p2wpkh({ pubkey: key.publicKey, network }).address;
  expect(witnessAddress.startsWith('be1q')).toBe(true);
  const prev = new bitcoin.Transaction();
  prev.version = 2;
  prev.addInput(Buffer.alloc(32, 9), 1);
  prev.addOutput(bitcoin.address.toOutputScript(witnessAddress, network), 100000n);
  const tx = spendSynthetic(prev, key, network);
  expect(tx.ins[0].script.length).toBe(0);
  expect(tx.ins[0].witness).toHaveLength(2);
  expect(Buffer.from(tx.ins[0].witness[1]).equals(Buffer.from(key.publicKey))).toBe(true);
});
