/** @jest-environment node */
import { Buffer } from 'buffer';
import {
  addressForms,
  addressesFromPubkey,
  addressesFromWif,
  companionAddress,
  normalizeAddress,
  parseAddress,
  sameAddressKey,
} from './addressFormat';

const WIF_A = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';
const P2PKH_A = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';
const P2WPKH_A = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';
const WIF_B = 'KwHcZJGj2U4H97CSjYERuQvU8RYMWUSUjUqt4C4DaYyLL6udseoj';
const P2PKH_B = '1NVYv5jmr9JRF3usPZJQmJFJhbQhrPESTP';
const WIF_UNCOMPRESSED = '5HpjE2Hs7vjU4SN3YyPQCdhzCu92WoEeuE6PWNuiPyTu3ESGnzn';
const P2PKH_UNCOMPRESSED = '1BCwRkTsYzK5aNK4sdF7Bpti3PhrkPtLc4';

test('a 1 address and its be1q form share one hash160', () => {
  const legacy = parseAddress(P2PKH_A);
  const witness = parseAddress(P2WPKH_A);
  expect(legacy.type).toBe('p2pkh');
  expect(witness.type).toBe('p2wpkh');
  expect(legacy.hash160.equals(witness.hash160)).toBe(true);
  expect(sameAddressKey(P2PKH_A, P2WPKH_A)).toBe(true);
  expect(sameAddressKey(P2PKH_A, P2WPKH_A.toUpperCase())).toBe(true);
  expect(companionAddress(P2PKH_A)).toBe(P2WPKH_A);
  expect(companionAddress(P2WPKH_A)).toBe(P2PKH_A);
  expect(addressForms(P2PKH_A)).toEqual([P2PKH_A, P2WPKH_A]);
});

test('be1 addresses normalize to lowercase and a different key does not match', () => {
  expect(normalizeAddress(`  ${P2WPKH_A.toUpperCase()} `)).toBe(P2WPKH_A);
  expect(normalizeAddress(P2PKH_A)).toBe(P2PKH_A);
  expect(sameAddressKey(P2PKH_A, P2PKH_B)).toBe(false);
  expect(parseAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4')).toBeNull();
  expect(parseAddress('be1qqurswpc8qurswpc8qurswpc8qurswpc8qurswpc8qurswpc8qursupc2vn')).toBeNull();
});

test('a compressed WIF derives both forms and an uncompressed WIF derives only 1', () => {
  expect(addressesFromWif(WIF_A)).toEqual({ p2pkh: P2PKH_A, p2wpkh: P2WPKH_A, compressed: true });
  expect(addressesFromWif(WIF_B).p2pkh).toBe(P2PKH_B);
  const uncompressed = addressesFromWif(WIF_UNCOMPRESSED);
  expect(uncompressed.p2pkh).toBe(P2PKH_UNCOMPRESSED);
  expect(uncompressed.p2wpkh).toBeNull();
  expect(uncompressed.compressed).toBe(false);
  const pub = Buffer.from('041b84c5567b126440995d3ed5aaba0565d71e1834604819ff9c17f5e9d5dd078f70beaf8f588b541507fed6a642c5ab42dfdf8120a7f639de5122d47a69a8e8d1', 'hex');
  expect(addressesFromPubkey(pub).p2wpkh).toBeNull();
});
