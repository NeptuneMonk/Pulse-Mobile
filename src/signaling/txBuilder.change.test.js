/** @jest-environment node */
import { webcrypto } from 'crypto';
import { addressesFromWif } from './addressFormat';
import {
  getChangeAddress,
  publishedChangeAddress,
  shouldCreateChangeOutput,
} from './txBuilder';
import { ADDRESS_FORM_KEY } from '../storage/addressForm';

if (!global.crypto) global.crypto = webcrypto;

const WIF = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
    clear: () => { data.clear(); },
  };
}

beforeEach(() => {
  global.localStorage = memoryStorage();
});

test('leftover ELEK returns to the published address, not the derived change key', () => {
  localStorage.setItem(ADDRESS_FORM_KEY, 'legacy');
  const forms = addressesFromWif(WIF);
  const changeAddress = getChangeAddress(WIF);
  expect(publishedChangeAddress(forms.p2pkh)).toBe(forms.p2pkh);
  expect(changeAddress).not.toBe(forms.p2pkh);
  expect(changeAddress.startsWith('1')).toBe(true);
});

test('a be1q identity returns change to the published be1q address', () => {
  localStorage.setItem(ADDRESS_FORM_KEY, 'bech32');
  const forms = addressesFromWif(WIF);
  const changeAddress = getChangeAddress(WIF);
  expect(publishedChangeAddress(forms.p2wpkh)).toBe(forms.p2wpkh);
  expect(changeAddress).toMatch(/^be1q/);
  expect(changeAddress).not.toBe(forms.p2wpkh);
});

test('change outputs stay above the RING and ANSW dust markers', () => {
  expect(shouldCreateChangeOutput(99665043, 547)).toBe(true);
  expect(shouldCreateChangeOutput(549, 547)).toBe(true);
  expect(shouldCreateChangeOutput(547, 547)).toBe(false);
  expect(shouldCreateChangeOutput(548, 547)).toBe(false);
  expect(shouldCreateChangeOutput(548, 548)).toBe(false);
  expect(shouldCreateChangeOutput(546, 547)).toBe(false);
  expect(shouldCreateChangeOutput(400, 547)).toBe(false);
});
