/** @jest-environment node */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';
import { addressesFromWif } from '../signaling/addressFormat';
import {
  acceptProfileSeq,
  decodeProfilePayload,
  deriveAddress,
  encodeProfilePayload,
  profileFromTx,
  signProfileRecord,
  uncompressedCoords,
  verifyProfileRecord,
} from './profile';

bitcoin.initEccLib(ecc);
const ECPair = ECPairFactory(ecc);

const WIF = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';
const OTHER_WIF = 'KwHcZJGj2U4H97CSjYERuQvU8RYMWUSUjUqt4C4DaYyLL6udseoj';

function identity(wif = WIF) {
  const network = getBitcoinjsNetwork();
  const key = ECPair.fromWIF(wif, network);
  const forms = addressesFromWif(wif);
  return {
    key,
    privateKey: Buffer.from(key.privateKey),
    pubkey: Buffer.from(key.publicKey).toString('hex'),
    forms,
  };
}

function signedProfile(overrides = {}, wif = WIF) {
  const id = identity(wif);
  return signProfileRecord({
    address: id.forms.p2wpkh,
    pubkey: id.pubkey,
    name: 'Ada',
    handle: 'ada',
    bio: 'Calls over Elektron.',
    emoji: '📡',
    seq: 3,
    timestamp: 1700000000,
    ...overrides,
  }, id.privateKey);
}

function selfSpendTx(record, address) {
  const payload = encodeProfilePayload(record);
  const scripts = require('./opReturn').encodeOpReturnScripts(payload);
  return {
    txid: 'aa'.repeat(32),
    vin: [{ prevout: { scriptpubkey_address: address } }],
    vout: scripts.map((script) => ({ value: 0, scriptpubkey: script.toString('hex') })),
    status: { confirmed: true, block_height: 100, block_time: 1700000000 },
  };
}

test('a signed PLSP profile verifies for both be1q and 1 addresses', () => {
  const id = identity();
  const bech32 = signedProfile({ address: id.forms.p2wpkh });
  const legacy = signedProfile({ address: id.forms.p2pkh });
  expect(verifyProfileRecord(bech32, id.forms.p2wpkh).ok).toBe(true);
  expect(verifyProfileRecord(legacy, id.forms.p2pkh).ok).toBe(true);
  expect(verifyProfileRecord(bech32, id.forms.p2pkh).ok).toBe(true);
  const coords = uncompressedCoords(id.pubkey);
  expect(coords.pkx).toHaveLength(64);
  expect(coords.pky).toHaveLength(64);
  expect(deriveAddress(id.pubkey, id.forms.p2wpkh)).toBe(id.forms.p2wpkh);
  expect(deriveAddress(id.pubkey, id.forms.p2pkh)).toBe(id.forms.p2pkh);
});

test('an invalid compressed point is rejected', () => {
  const id = identity();
  const record = signedProfile();
  record.pubkey = `02${'ff'.repeat(32)}`;
  expect(verifyProfileRecord(record, id.forms.p2wpkh).ok).toBe(false);
  expect(verifyProfileRecord(record, id.forms.p2wpkh).reason).toBe('invalid-record');
});

test('a profile whose pubkey does not derive the target address is rejected', () => {
  const id = identity();
  const other = identity(OTHER_WIF);
  const record = signedProfile({ address: other.forms.p2wpkh, pubkey: other.pubkey }, OTHER_WIF);
  const result = verifyProfileRecord(record, id.forms.p2wpkh);
  expect(result.ok).toBe(false);
  expect(result.reason).toBe('wrong-address');
});

test('tampering with a signed field fails verification', () => {
  const id = identity();
  const record = signedProfile();
  record.name = 'Eve';
  const result = verifyProfileRecord(record, id.forms.p2wpkh);
  expect(result.ok).toBe(false);
  expect(result.reason).toBe('bad-signature');
});

test('a third-party tx that does not spend from the profile address is rejected', () => {
  const id = identity();
  const other = identity(OTHER_WIF);
  const record = signedProfile();
  const spoof = selfSpendTx(record, other.forms.p2wpkh);
  const result = profileFromTx(spoof, id.forms.p2wpkh);
  expect(result.ok).toBe(false);
  expect(result.reason).toBe('not-self-spend');
  const honest = selfSpendTx(record, id.forms.p2pkh);
  expect(profileFromTx(honest, id.forms.p2wpkh).ok).toBe(true);
});

test('seq rollback below the pinned profile seq is rejected', () => {
  const id = identity();
  const record = signedProfile({ seq: 2 });
  expect(acceptProfileSeq(2, 4)).toBe(false);
  expect(acceptProfileSeq(4, 4)).toBe(true);
  const result = verifyProfileRecord(record, id.forms.p2wpkh, { pinnedProfileSeq: 4 });
  expect(result.ok).toBe(false);
  expect(result.reason).toBe('seq-rollback');
});

test('remote avatar URLs are rejected', () => {
  const id = identity();
  expect(() => signProfileRecord({
    address: id.forms.p2wpkh,
    pubkey: id.pubkey,
    name: 'Ada',
    avatar: 'https://example.com/ada.png',
    seq: 1,
    timestamp: 1700000000,
  }, id.privateKey)).toThrow(/not valid/);
  const record = signedProfile();
  record.avatar = 'http://cdn.example/a.png';
  expect(verifyProfileRecord(record, id.forms.p2wpkh).reason).toBe('remote-avatar');
});

test('PLSP payload encoding round-trips magic, version, and JSON fields', () => {
  const record = signedProfile();
  const payload = encodeProfilePayload(record);
  expect(payload.subarray(0, 4).toString('ascii')).toBe('PLSP');
  expect(payload[4]).toBe(0x01);
  expect(decodeProfilePayload(payload)).toMatchObject({
    address: record.address,
    pubkey: record.pubkey,
    name: 'Ada',
    seq: 3,
  });
});
