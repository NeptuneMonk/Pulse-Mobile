import { addContact, loadContacts, removeContact } from './contacts';

const BE1 = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';
const LEGACY = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';

beforeEach(() => {
  localStorage.clear();
});

const PKX = 'aa'.repeat(32);
const PKY = 'bb'.repeat(32);

test('an uppercase be1 contact is saved lowercase and replaces the same key', () => {
  addContact({ name: 'Kat', address: BE1.toUpperCase(), pkx: PKX, pky: PKY });
  expect(loadContacts()[0].address).toBe(BE1);
  addContact({ name: 'Kat', address: LEGACY, pkx: PKX, pky: PKY });
  const rows = loadContacts();
  expect(rows).toHaveLength(1);
  expect(rows[0].address).toBe(LEGACY);
  removeContact(BE1.toUpperCase());
  expect(loadContacts()).toHaveLength(0);
});

test('a pinned calling key is never silently overwritten and a lower seq is rejected', () => {
  addContact({
    name: 'Ada',
    address: LEGACY,
    pkx: PKX,
    pky: PKY,
    profileSeq: 4,
  });
  expect(() => addContact({
    name: 'Ada',
    address: LEGACY,
    pkx: 'cc'.repeat(32),
    pky: 'dd'.repeat(32),
    profileSeq: 5,
  })).toThrow(/pinned calling key/);
  expect(loadContacts()[0].pkx).toBe(PKX);
  expect(() => addContact({
    name: 'Ada',
    address: LEGACY,
    pkx: PKX,
    pky: PKY,
    profileSeq: 3,
  })).toThrow(/older than the pinned/);
  expect(loadContacts()[0].profileSeq).toBe(4);
});
