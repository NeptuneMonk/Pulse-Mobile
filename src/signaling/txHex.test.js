/** @jest-environment node */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';
import { p2wpkhAddressFromWitness, txFromHex } from './txHex';

bitcoin.initEccLib(ecc);
const ECPair = ECPairFactory(ecc);

test('a P2WPKH input with an empty scriptSig recovers the be1q address from witness', () => {
  const network = getBitcoinjsNetwork();
  const key = ECPair.fromWIF('KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH', network);
  const address = bitcoin.payments.p2wpkh({ pubkey: key.publicKey, network }).address;

  const prev = new bitcoin.Transaction();
  prev.version = 2;
  prev.addInput(Buffer.alloc(32, 3), 0);
  prev.addOutput(bitcoin.address.toOutputScript(address, network), 50000n);

  const psbt = new bitcoin.Psbt({ network });
  psbt.addInput({
    hash: prev.getId(),
    index: 0,
    nonWitnessUtxo: Buffer.from(prev.toHex(), 'hex'),
  });
  psbt.addOutput({
    address: bitcoin.payments.p2pkh({ pubkey: key.publicKey, network }).address,
    value: 40000n,
  });
  psbt.signInput(0, key);
  psbt.finalizeAllInputs();
  const spent = psbt.extractTransaction();
  expect(spent.ins[0].script.length).toBe(0);
  expect(spent.ins[0].witness.length).toBe(2);

  const decoded = txFromHex(spent.toHex());
  expect(decoded.vin[0].prevout.scriptpubkey_address).toBe(address);
  expect(p2wpkhAddressFromWitness(spent.ins[0].witness, network)).toBe(address);
  expect(decoded.vout[0].scriptpubkey_address).toMatch(/^1/);
});
