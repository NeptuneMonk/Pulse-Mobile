import { addContact, loadContacts, removeContact } from './contacts';

const BE1 = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';
const LEGACY = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';

beforeEach(() => {
  localStorage.clear();
});

test('an uppercase be1 contact is saved lowercase and replaces the same key', () => {
  addContact({ name: 'Kat', address: BE1.toUpperCase(), pkx: 'aa', pky: 'bb' });
  expect(loadContacts()[0].address).toBe(BE1);
  addContact({ name: 'Kat', address: LEGACY, pkx: 'aa', pky: 'bb' });
  const rows = loadContacts();
  expect(rows).toHaveLength(1);
  expect(rows[0].address).toBe(LEGACY);
  removeContact(BE1.toUpperCase());
  expect(loadContacts()).toHaveLength(0);
});
