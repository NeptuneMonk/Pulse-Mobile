/** @jest-environment node */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { webcrypto } from 'crypto';
import { getBitcoinjsNetwork } from '../config/chain';
import { addressesFromWif } from '../signaling/addressFormat';
import { loadContacts } from '../contacts/contacts';
import { loadLastPublished } from '../storage/profileState';
import {
  publishContactsBackupOnChain,
  publishProfileOnChain,
  restoreBackupFromChain,
} from './chainPublish';

if (!global.crypto) global.crypto = webcrypto;

const WIF = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';

function fundingUtxo(address, value, fill) {
  const network = getBitcoinjsNetwork();
  const prev = new bitcoin.Transaction();
  prev.version = 2;
  prev.addInput(Buffer.alloc(32, fill), 0);
  prev.addOutput(bitcoin.address.toOutputScript(address, network), BigInt(value));
  return {
    txid: prev.getId(),
    vout: 0,
    value,
    address,
    rawTxHex: prev.toHex(),
  };
}

function identity() {
  const forms = addressesFromWif(WIF);
  return {
    wif: WIF,
    address: forms.p2pkh,
    changeAddress: forms.p2pkh,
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

test('Save & Publish builds a PLSP tx and records pending metadata without a live broadcast', async () => {
  const me = identity();
  const posted = [];
  const result = await publishProfileOnChain({
    identity: me,
    profile: { name: 'Ada', handle: 'ada', bio: 'Hello', emoji: '📡' },
    seq: 1,
    deps: {
      utxos: [fundingUtxo(me.address, 120000, 7)],
      broadcastTx: async (txHex) => {
        posted.push(txHex);
        return { success: true, txid: 'ab'.repeat(32) };
      },
    },
  });
  expect(posted).toHaveLength(1);
  expect(result.pending).toBe(true);
  expect(loadLastPublished()).toMatchObject({
    txid: 'ab'.repeat(32),
    seq: 1,
    publishedBlockHeight: 0,
    pending: true,
  });
});

test('publishing with no spendable credit fails closed as insufficient funds', async () => {
  const me = identity();
  await expect(publishProfileOnChain({
    identity: me,
    profile: { name: 'Ada' },
    seq: 1,
    deps: {
      utxos: [fundingUtxo(me.address, 200, 3)],
      broadcastTx: async () => {
        throw new Error('should not broadcast');
      },
    },
  })).rejects.toMatchObject({ code: 'insufficient-funds' });
});

test('encrypted contacts backup publish and restore merge stay non-destructive', async () => {
  const me = identity();
  const local = [{
    name: 'Local',
    address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
    pkx: 'aa'.repeat(32),
    pky: 'bb'.repeat(32),
  }];
  localStorage.setItem('pulse_contacts', JSON.stringify(local));
  await publishContactsBackupOnChain({
    identity: me,
    contacts: local,
    seq: 1,
    deps: {
      utxos: [fundingUtxo(me.address, 150000, 8)],
      broadcastTx: async () => ({ success: true, txid: 'cd'.repeat(32) }),
    },
  });

  const restored = await restoreBackupFromChain({
    identity: me,
    preview: {
      status: 'found',
      contactCount: 2,
      backup: {
        contacts: [
          {
            name: 'Remote local',
            address: local[0].address,
            pkx: 'ff'.repeat(32),
            pky: 'ee'.repeat(32),
          },
          {
            name: 'New friend',
            address: '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD',
            pkx: '11'.repeat(32),
            pky: '22'.repeat(32),
          },
        ],
      },
      meta: {
        txid: 'cd'.repeat(32),
        seq: 1,
        publishedAtMs: Date.now(),
        publishedBlockHeight: 12,
      },
    },
  });
  expect(restored.contacts).toHaveLength(2);
  expect(loadContacts().find((row) => row.name === 'Local').pkx).toBe('aa'.repeat(32));
  expect(loadContacts().some((row) => row.name === 'New friend')).toBe(true);
});
