/** @jest-environment node */
import { Buffer } from 'buffer';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';
import { addressesFromWif } from '../signaling/addressFormat';
import { encodeOpReturnScripts } from '../protocol/opReturn';
import { encodeProfilePayload, signProfileRecord, uncompressedCoords } from '../protocol/profile';
import { encodePulseId } from './pulseId';
import { addContact, loadContacts } from './contacts';
import { MISSING_PROFILE_COPY, resolveAddContact } from './lookup';

const ECPair = ECPairFactory(ecc);
const WIF = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';

function identity() {
  const key = ECPair.fromWIF(WIF, getBitcoinjsNetwork());
  const forms = addressesFromWif(WIF);
  return {
    privateKey: Buffer.from(key.privateKey),
    pubkey: Buffer.from(key.publicKey).toString('hex'),
    forms,
    coords: uncompressedCoords(Buffer.from(key.publicKey).toString('hex')),
  };
}

function profileTx(id, seq = 2) {
  const record = signProfileRecord({
    address: id.forms.p2pkh,
    pubkey: id.pubkey,
    name: 'Ada',
    handle: 'ada',
    bio: 'Calls over Elektron.',
    emoji: '📡',
    seq,
    timestamp: 1700000000 + seq,
  }, id.privateKey);
  const scripts = encodeOpReturnScripts(encodeProfilePayload(record));
  return {
    txid: `${seq}`.repeat(64).slice(0, 64),
    vin: [{ prevout: { scriptpubkey_address: id.forms.p2pkh } }],
    vout: scripts.map((script) => ({ value: 0, scriptpubkey: script.toString('hex') })),
    status: { confirmed: true, block_height: 40 + seq, block_time: 1700000000 + seq },
  };
}

beforeEach(() => {
  const store = {};
  global.localStorage = {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { Object.keys(store).forEach((key) => delete store[key]); },
  };
});

test('legacy pulse://id and address|pubkey still resolve without a chain lookup', async () => {
  const id = identity();
  const legacy = encodePulseId({
    address: id.forms.p2pkh,
    pkx: id.coords.pkx,
    pky: id.coords.pky,
    name: 'Ada',
    includePublic: true,
  });
  const fromLink = await resolveAddContact(legacy);
  expect(fromLink.ok).toBe(true);
  expect(fromLink.preview).toMatchObject({ address: id.forms.p2pkh, name: 'Ada', pkx: id.coords.pkx });

  const fromPipe = await resolveAddContact(`${id.forms.p2pkh}|${id.coords.pkx}|${id.coords.pky}`);
  expect(fromPipe.ok).toBe(true);
  expect(fromPipe.preview.pky).toBe(id.coords.pky);
});

test('short IDs look up a verified profile and pin seq on add', async () => {
  const id = identity();
  const tx = profileTx(id, 4);
  const resolved = await resolveAddContact(`https://pulsemobile.app/#add=${id.forms.p2pkh}`, {
    fetchPage: async (_address, after) => (after ? [] : [tx]),
  });
  expect(resolved.ok).toBe(true);
  expect(resolved.preview).toMatchObject({
    name: 'Ada',
    handle: 'ada',
    bio: 'Calls over Elektron.',
    emoji: '📡',
    profileSeq: 4,
    pkx: id.coords.pkx,
    pky: id.coords.pky,
  });
  addContact(resolved.preview);
  expect(loadContacts()[0]).toMatchObject({
    address: id.forms.p2pkh,
    pkx: id.coords.pkx,
    pky: id.coords.pky,
    profileSeq: 4,
  });
});

test('missing or pruned profiles fail closed with the offline-ID copy', async () => {
  const id = identity();
  const missing = await resolveAddContact(`pulse:${id.forms.p2pkh}`, {
    fetchPage: async () => [],
  });
  expect(missing).toMatchObject({ ok: false, reason: 'not_found', message: MISSING_PROFILE_COPY });
});

test('a lookup never replaces a pinned pubkey or accepts a lower seq', async () => {
  const id = identity();
  addContact({
    name: 'Ada',
    address: id.forms.p2pkh,
    pkx: '11'.repeat(32),
    pky: '22'.repeat(32),
    profileSeq: 1,
  });
  const tx = profileTx(id, 4);
  const conflict = await resolveAddContact(id.forms.p2pkh, {
    contacts: loadContacts(),
    fetchPage: async (_address, after) => (after ? [] : [tx]),
  });
  expect(conflict.ok).toBe(false);
  expect(conflict.reason).toBe('pinned-key');
  expect(loadContacts()[0].pkx).toBe('11'.repeat(32));
});
