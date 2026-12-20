/** @jest-environment node */
import { webcrypto } from 'crypto';
import { addressesFromWif } from '../signaling/addressFormat';

if (!global.crypto) global.crypto = webcrypto;
import { getChangeAddress } from '../signaling/txBuilder';
import { encodePulseId, decodePulseId } from '../contacts/pulseId';
import { addContact, loadContacts } from '../contacts/contacts';
import { ADDRESS_FORM_KEY } from './addressForm';
import { importIdentity, loadOrCreateIdentity } from './keys';

const EXISTING_WIF = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';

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

test('a brand-new identity is published as be1q and marked bech32', () => {
  const identity = loadOrCreateIdentity();
  const forms = addressesFromWif(identity.wif);
  expect(identity.address).toBe(forms.p2wpkh);
  expect(identity.address.startsWith('be1q')).toBe(true);
  expect(identity.changeAddress.startsWith('be1q')).toBe(true);
  expect(identity.changeAddress).not.toBe(identity.address);
  expect(identity.addressForm).toBe('bech32');
  expect(localStorage.getItem(ADDRESS_FORM_KEY)).toBe('bech32');
  expect(getChangeAddress(identity.wif)).toBe(identity.changeAddress);

  const again = loadOrCreateIdentity();
  expect(again.address).toBe(identity.address);
  expect(again.wif).toBe(identity.wif);
});

test('an existing WIF with no form marker stays on 1 and is marked legacy', () => {
  localStorage.setItem('pulse_signaling_wif', EXISTING_WIF);
  const forms = addressesFromWif(EXISTING_WIF);
  const identity = loadOrCreateIdentity();
  expect(identity.wif).toBe(EXISTING_WIF);
  expect(identity.address).toBe(forms.p2pkh);
  expect(identity.address.startsWith('1')).toBe(true);
  expect(identity.changeAddress.startsWith('1')).toBe(true);
  expect(identity.addressForm).toBe('legacy');
  expect(localStorage.getItem(ADDRESS_FORM_KEY)).toBe('legacy');

  const again = loadOrCreateIdentity();
  expect(again.address).toBe(forms.p2pkh);
});

test('a be1q Pulse ID and contact round-trip without changing the address', () => {
  const identity = loadOrCreateIdentity();
  const text = encodePulseId({
    address: identity.address,
    pkx: identity.pkx,
    pky: identity.pky,
    name: 'Kat',
    includePublic: true,
  });
  const parsed = decodePulseId(text);
  expect(parsed.address).toBe(identity.address);
  const saved = addContact(parsed);
  expect(saved.address).toBe(identity.address);
  expect(loadContacts()[0].address).toBe(identity.address);
});

test('importing a WIF on a device with no published form restores the 1 address', () => {
  const identity = importIdentity(EXISTING_WIF);
  expect(identity.address).toBe(addressesFromWif(EXISTING_WIF).p2pkh);
  expect(localStorage.getItem(ADDRESS_FORM_KEY)).toBe('legacy');
});
