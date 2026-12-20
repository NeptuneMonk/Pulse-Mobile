/** @jest-environment node */
import { Buffer } from 'buffer';
import { webcrypto } from 'crypto';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';

if (!global.crypto) global.crypto = webcrypto;
import { getBitcoinjsNetwork, getP2fkVersionByte } from '../config/chain';
import { encodePayloadToAddresses } from './p2fk';
import { txFromHex } from './txHex';
import { decodeCallSignal } from './webrtcPhone';
import { publishedChangeAddress } from './txBuilder';

bitcoin.initEccLib(ecc);
const ECPair = ECPairFactory(ecc);

function buildSignal({ dust, changeAddress, changeValue, fundRecipient = false }) {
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
  const dataAddresses = encodePayloadToAddresses(Buffer.from('SEC:4:TEST', 'utf8'), getP2fkVersionByte());
  const tx = new bitcoin.Transaction();
  tx.addInput(Buffer.alloc(32, 0x11), 0);
  tx.ins[0].script = bitcoin.script.compile([
    Buffer.from('3006020101020101', 'hex'),
    Buffer.from(sender.publicKey),
  ]);
  for (const address of [...dataAddresses, recipientAddress, senderAddress]) {
    tx.addOutput(bitcoin.address.toOutputScript(address, network), BigInt(dust));
  }
  if (fundRecipient) {
    tx.addOutput(bitcoin.address.toOutputScript(recipientAddress, network), 100000n);
  }
  tx.addOutput(
    bitcoin.address.toOutputScript(changeAddress || publishedChangeAddress(senderAddress), network),
    BigInt(changeValue),
  );
  const decoded = txFromHex(tx.toHex(), tx.getId());
  decoded.hex = tx.toHex();
  return { decoded, senderAddress, recipientAddress };
}

test('RING still decodes when leftover ELEK returns to the sender published address', () => {
  const built = buildSignal({ dust: 547, changeValue: 99665043 });
  const signal = decodeCallSignal(built.decoded, built.recipientAddress, null);
  expect(signal).toBeTruthy();
  expect(signal.type).toBe('RING');
  expect(built.decoded.vout.filter((out) => (
    out.value === 547 && out.scriptpubkey_address === built.senderAddress
  ))).toHaveLength(1);
  expect(built.decoded.vout[built.decoded.vout.length - 1]).toMatchObject({
    value: 99665043,
    scriptpubkey_address: built.senderAddress,
  });
});

test('a funded RING still decodes when change returns to the sender', () => {
  const built = buildSignal({ dust: 547, changeValue: 50000000, fundRecipient: true });
  const signal = decodeCallSignal(built.decoded, built.recipientAddress, null);
  expect(signal).toBeTruthy();
  expect(signal.type).toBe('RING');
  expect(built.decoded.vout.some((out) => (
    out.value === 100000 && out.scriptpubkey_address === built.recipientAddress
  ))).toBe(true);
});

test('ANSW still decodes when leftover ELEK returns to the answerer published address', () => {
  const built = buildSignal({ dust: 548, changeValue: 88000000 });
  const signal = decodeCallSignal(built.decoded, built.recipientAddress, null);
  expect(signal).toBeTruthy();
  expect(signal.type).toBe('ANSW');
});
