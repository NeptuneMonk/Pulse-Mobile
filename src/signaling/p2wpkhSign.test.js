/** @jest-environment node */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';

bitcoin.initEccLib(ecc);
const ECPair = ECPairFactory(ecc);

test('bitcoinjs signs a P2WPKH input from nonWitnessUtxo and pays a be1q output', () => {
  const network = getBitcoinjsNetwork();
  const key = ECPair.fromWIF('KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH', network);
  const witnessAddress = bitcoin.payments.p2wpkh({ pubkey: key.publicKey, network }).address;
  const legacyAddress = bitcoin.payments.p2pkh({ pubkey: key.publicKey, network }).address;
  expect(witnessAddress.startsWith('be1q')).toBe(true);
  expect(legacyAddress.startsWith('1')).toBe(true);

  const prev = new bitcoin.Transaction();
  prev.version = 2;
  prev.addInput(Buffer.alloc(32, 9), 1);
  prev.addOutput(bitcoin.address.toOutputScript(witnessAddress, network), 80000n);

  const psbt = new bitcoin.Psbt({ network });
  psbt.addInput({
    hash: prev.getId(),
    index: 0,
    nonWitnessUtxo: Buffer.from(prev.toHex(), 'hex'),
    sequence: 0xfffffffd,
  });
  psbt.addOutput({ address: witnessAddress, value: 20000n });
  psbt.addOutput({ address: legacyAddress, value: 50000n });
  psbt.signInput(0, key);
  psbt.finalizeAllInputs();
  const tx = psbt.extractTransaction();
  expect(tx.ins[0].script.length).toBe(0);
  expect(tx.ins[0].witness).toHaveLength(2);
  expect(Buffer.from(tx.ins[0].witness[1]).equals(Buffer.from(key.publicKey))).toBe(true);
  expect(bitcoin.address.fromOutputScript(tx.outs[0].script, network)).toBe(witnessAddress);
});
