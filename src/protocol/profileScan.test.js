/** @jest-environment node */
import { Buffer } from 'buffer';
import { webcrypto } from 'crypto';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';
import { addressesFromWif } from '../signaling/addressFormat';
import { encodeOpReturnScripts } from './opReturn';
import { encodeProfilePayload, signProfileRecord } from './profile';
import { encryptContactsBackup } from './contactsBackup';
import { addressTxsPageUrl, scanLatestBackup, scanLatestProfile } from './profileScan';

if (!global.crypto) global.crypto = webcrypto;

const ECPair = ECPairFactory(ecc);
const WIF = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';
const OTHER_WIF = 'KwHcZJGj2U4H97CSjYERuQvU8RYMWUSUjUqt4C4DaYyLL6udseoj';

function identity(wif = WIF) {
  const key = ECPair.fromWIF(wif, getBitcoinjsNetwork());
  const forms = addressesFromWif(wif);
  return {
    privateKey: Buffer.from(key.privateKey),
    pubkey: Buffer.from(key.publicKey).toString('hex'),
    forms,
  };
}

function profileTx({ id, seq, height, txid, spendAddress, confirmed = true }) {
  const record = signProfileRecord({
    address: id.forms.p2wpkh,
    pubkey: id.pubkey,
    name: `Seq ${seq}`,
    seq,
    timestamp: 1700000000 + seq,
  }, id.privateKey);
  const scripts = encodeOpReturnScripts(encodeProfilePayload(record));
  return {
    txid,
    vin: [{ prevout: { scriptpubkey_address: spendAddress || id.forms.p2wpkh } }],
    vout: scripts.map((script) => ({ value: 0, scriptpubkey: script.toString('hex') })),
    status: { confirmed, block_height: height, block_time: 1700000000 + seq },
  };
}

test('the scanner pages with after_txid and ignores spam while keeping the highest seq', async () => {
  const id = identity();
  const other = identity(OTHER_WIF);
  const page1 = [
    profileTx({ id, seq: 1, height: 10, txid: '11'.repeat(32) }),
    { txid: '22'.repeat(32), vin: [{ prevout: { scriptpubkey_address: id.forms.p2wpkh } }], vout: [{ value: 1000, scriptpubkey_address: id.forms.p2wpkh }], status: { confirmed: true, block_height: 11 } },
    profileTx({ id, seq: 9, height: 12, txid: '33'.repeat(32), spendAddress: other.forms.p2wpkh }),
    ...Array.from({ length: 7 }, (_, i) => ({
      txid: `${(40 + i).toString(16).padStart(2, '0')}`.repeat(32),
      vin: [{ prevout: { scriptpubkey_address: other.forms.p2wpkh } }],
      vout: [{ value: 5000, scriptpubkey_address: other.forms.p2wpkh }],
      status: { confirmed: true, block_height: 13 + i },
    })),
  ];
  expect(page1).toHaveLength(10);
  const page2 = [
    profileTx({ id, seq: 4, height: 30, txid: 'aa'.repeat(32) }),
    profileTx({ id, seq: 3, height: 29, txid: 'bb'.repeat(32), spendAddress: id.forms.p2pkh }),
  ];
  const calls = [];
  const fetchPage = async (address, afterTxid) => {
    calls.push({ address, afterTxid });
    if (afterTxid) return page2;
    return page1;
  };
  const found = await scanLatestProfile(id.forms.p2wpkh, { fetchPage, pageCap: 5 });
  expect(found.status).toBe('found');
  expect(found.seq).toBe(4);
  expect(found.record.name).toBe('Seq 4');
  expect(calls.some((call) => call.afterTxid === page1[page1.length - 1].txid)).toBe(true);
  expect(addressTxsPageUrl(id.forms.p2wpkh, 'abc')).toMatch(/\?after_txid=abc$/);
  expect(addressTxsPageUrl(id.forms.p2wpkh)).not.toMatch(/\/txs\/chain\//);
});

test('the scanner fails closed when nothing valid is published', async () => {
  const id = identity();
  const empty = await scanLatestProfile(id.forms.p2wpkh, {
    fetchPage: async () => [],
  });
  expect(empty).toEqual({ status: 'not_found', record: null });
  const pruned = await scanLatestBackup(id.forms.p2wpkh, id.privateKey, {
    fetchPage: async () => ([{
      txid: 'cc'.repeat(32),
      vin: [{ prevout: { scriptpubkey_address: id.forms.p2wpkh } }],
      vout: [{ value: 0, scriptpubkey: '6a044d4d4d4d' }],
      status: { confirmed: true, block_height: 1 },
    }]),
  });
  expect(pruned.status).toBe('not_found');
});

test('a PLSB backup scan decrypts and selects the highest seq', async () => {
  const id = identity();
  const older = await encryptContactsBackup({
    privateKey: id.privateKey, address: id.forms.p2wpkh, seq: 1, contacts: [],
  });
  const newer = await encryptContactsBackup({
    privateKey: id.privateKey, address: id.forms.p2wpkh, seq: 6, contacts: [{ name: 'Ada', address: id.forms.p2pkh }],
  });
  const rows = [older, newer].map((enc, index) => ({
    txid: `${index + 1}`.repeat(64).slice(0, 64),
    vin: [{ prevout: { scriptpubkey_address: id.forms.p2pkh } }],
    vout: encodeOpReturnScripts(enc.payload).map((script) => ({ value: 0, scriptpubkey: script.toString('hex') })),
    status: { confirmed: true, block_height: 50 + index, block_time: 1700000200 + index },
  }));
  const found = await scanLatestBackup(id.forms.p2wpkh, id.privateKey, {
    fetchPage: async (_address, after) => (after ? [] : rows),
  });
  expect(found.status).toBe('found');
  expect(found.seq).toBe(6);
  expect(found.record.contacts[0].name).toBe('Ada');
});
