/** @jest-environment node */
import { webcrypto } from 'crypto';
import { Buffer } from 'buffer';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';
import { addressesFromWif } from '../signaling/addressFormat';
import {
  decryptContactsBackup,
  encryptContactsBackup,
  mergeRestoredContacts,
  padPlaintext,
  paddedBucketSize,
  unpadPlaintext,
} from './contactsBackup';

if (!global.crypto) global.crypto = webcrypto;

const ECPair = ECPairFactory(ecc);
const WIF = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';
const OTHER_WIF = 'KwHcZJGj2U4H97CSjYERuQvU8RYMWUSUjUqt4C4DaYyLL6udseoj';

function identity(wif = WIF) {
  const key = ECPair.fromWIF(wif, getBitcoinjsNetwork());
  return {
    privateKey: Buffer.from(key.privateKey),
    address: addressesFromWif(wif).p2wpkh,
  };
}

function sampleContacts(count = 2) {
  return Array.from({ length: count }, (_, i) => ({
    name: `Contact ${i}`,
    address: i % 2 === 0 ? '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD' : 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz',
    pkx: 'ab'.repeat(32),
    pky: 'cd'.repeat(32),
    handle: `h${i}`,
    note: `note ${i}`,
    emoji: '🔹',
    avatar: '',
    addedAt: 1700000000000 + i,
    profileSeq: i + 1,
  }));
}

test('AES-256-GCM contacts backup round-trips every contact field', async () => {
  const id = identity();
  const contacts = sampleContacts(3);
  const encrypted = await encryptContactsBackup({
    privateKey: id.privateKey,
    address: id.address,
    seq: 4,
    updatedAt: 1700000100,
    contacts,
  });
  expect(encrypted.payload.subarray(0, 4).toString('ascii')).toBe('PLSB');
  expect(encrypted.payload[4]).toBe(0x01);
  const decoded = await decryptContactsBackup({
    privateKey: id.privateKey,
    address: id.address,
    payload: encrypted.payload,
  });
  expect(decoded.seq).toBe(4);
  expect(decoded.contacts).toHaveLength(3);
  expect(decoded.contacts[0]).toMatchObject({
    name: 'Contact 0',
    handle: 'h0',
    note: 'note 0',
    emoji: '🔹',
    pkx: 'ab'.repeat(32),
    pky: 'cd'.repeat(32),
    profileSeq: 1,
  });
});

test('each publish draws a fresh salt and IV', async () => {
  const id = identity();
  const first = await encryptContactsBackup({
    privateKey: id.privateKey, address: id.address, seq: 1, contacts: sampleContacts(1),
  });
  const second = await encryptContactsBackup({
    privateKey: id.privateKey, address: id.address, seq: 1, contacts: sampleContacts(1),
  });
  expect(first.salt.equals(second.salt)).toBe(false);
  expect(first.iv.equals(second.iv)).toBe(false);
  expect(first.payload.equals(second.payload)).toBe(false);
});

test('tampered ciphertext, wrong AAD, and the wrong key all fail closed', async () => {
  const id = identity();
  const other = identity(OTHER_WIF);
  const encrypted = await encryptContactsBackup({
    privateKey: id.privateKey, address: id.address, seq: 1, contacts: sampleContacts(1),
  });
  const tampered = Buffer.from(encrypted.payload);
  tampered[tampered.length - 1] ^= 0xff;
  expect(await decryptContactsBackup({
    privateKey: id.privateKey, address: id.address, payload: tampered,
  })).toBeNull();
  expect(await decryptContactsBackup({
    privateKey: id.privateKey, address: id.address, payload: encrypted.payload, aadAddress: other.address,
  })).toBeNull();
  expect(await decryptContactsBackup({
    privateKey: other.privateKey, address: id.address, payload: encrypted.payload,
  })).toBeNull();
});

test('plaintext is length-prefixed and padded to fixed size buckets', () => {
  expect(paddedBucketSize(10)).toBe(512);
  expect(paddedBucketSize(512)).toBe(512);
  expect(paddedBucketSize(513)).toBe(1024);
  expect(paddedBucketSize(1024)).toBe(1024);
  expect(paddedBucketSize(1025)).toBe(2048);
  const padded = padPlaintext(Buffer.from('hello contacts'));
  expect(padded.length).toBe(512);
  expect(Buffer.from(unpadPlaintext(padded)).toString()).toBe('hello contacts');
  const large = padPlaintext(Buffer.alloc(1200, 7));
  expect(large.length).toBe(2048);
  expect(unpadPlaintext(large).length).toBe(1200);
});

test('a 50-contact backup encrypts and the padded ciphertext stays near 6.5 KB', async () => {
  const id = identity();
  const contacts = Array.from({ length: 50 }, (_, i) => ({
    name: `Contact ${String(i).padStart(2, '0')} Name`,
    address: i % 2 === 0 ? '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD' : 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz',
    pkx: 'ab'.repeat(32),
    pky: 'cd'.repeat(32),
    handle: `handle${i}`,
    note: `A longer note for contact ${i} used in the backup size check.`,
    emoji: '🔹',
    addedAt: 1700000000000 + i,
    profileSeq: 1,
  }));
  const encrypted = await encryptContactsBackup({
    privateKey: id.privateKey,
    address: id.address,
    seq: 2,
    contacts,
  });
  expect(encrypted.paddedLength).toBeGreaterThanOrEqual(6144);
  expect(encrypted.payload.length).toBeGreaterThan(6000);
  const decoded = await decryptContactsBackup({
    privateKey: id.privateKey,
    address: id.address,
    payload: encrypted.payload,
  });
  expect(decoded.contacts).toHaveLength(50);
});

test('mergeRestoredContacts keeps local rows and does not downgrade a pinned pubkey', () => {
  const local = [
    {
      name: 'Local Ada',
      address: '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD',
      pkx: 'aa'.repeat(32),
      pky: 'bb'.repeat(32),
      profileSeq: 5,
    },
    {
      name: 'Only local',
      address: '1NVYv5jmr9JRF3usPZJQmJFJhbQhrPESTP',
      pkx: '11'.repeat(32),
      pky: '22'.repeat(32),
    },
  ];
  const restored = [
    {
      name: 'Restored Ada',
      address: 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz',
      pkx: 'ff'.repeat(32),
      pky: 'ee'.repeat(32),
      handle: 'ada',
      profileSeq: 3,
    },
    {
      name: 'New friend',
      address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
      pkx: '33'.repeat(32),
      pky: '44'.repeat(32),
    },
  ];
  const merged = mergeRestoredContacts(local, restored);
  expect(merged).toHaveLength(3);
  const ada = merged.find((row) => row.name === 'Local Ada');
  expect(ada.pkx).toBe('aa'.repeat(32));
  expect(ada.pky).toBe('bb'.repeat(32));
  expect(ada.handle).toBe('ada');
  expect(ada.profileSeq).toBe(5);
  expect(merged.some((row) => row.name === 'Only local')).toBe(true);
  expect(merged.some((row) => row.name === 'New friend')).toBe(true);
});
