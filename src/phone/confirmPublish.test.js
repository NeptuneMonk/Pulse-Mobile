/** @jest-environment node */
import {
  confirmationFromTx,
  confirmPendingPublishes,
  publishNeedsConfirmation,
} from './confirmPublish';
import { loadLastContactsBackup, loadLastPublished, saveLastContactsBackup, saveLastPublished } from '../storage/profileState';
import { explorerTxUrl } from '../config/chain';

const ADDRESS = '1GGXvLGmBvuRRPPD7JUFs4pWrznnP5SJPg';
const TXID = '6da72b804722dd92e96b2646dc00fa9ae6eb84f15f30c22017215124e773d419';

beforeEach(() => {
  const store = {};
  global.localStorage = {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { Object.keys(store).forEach((key) => delete store[key]); },
  };
});

test('explorer tx URLs point at the Elektron mempool transaction page', () => {
  expect(explorerTxUrl(TXID)).toBe(`https://mempool.elektron-net.org/tx/${TXID}`);
});

test('pending records need confirmation until a block height is stored', () => {
  expect(publishNeedsConfirmation(null)).toBe(false);
  expect(publishNeedsConfirmation({ txid: TXID, pending: true, publishedBlockHeight: 0 })).toBe(true);
  expect(publishNeedsConfirmation({ txid: TXID, pending: false, publishedBlockHeight: 0 })).toBe(true);
  expect(publishNeedsConfirmation({ txid: TXID, pending: false, publishedBlockHeight: 363693 })).toBe(false);
});

test('confirmation is read from address history status, not a tx lookup', () => {
  expect(confirmationFromTx({ status: { confirmed: false } })).toBeNull();
  expect(confirmationFromTx({
    txid: TXID,
    status: { confirmed: true, block_height: 363693, block_time: 1797792090 },
  })).toEqual({
    publishedBlockHeight: 363693,
    publishedAtMs: 1797792090 * 1000,
    pending: false,
  });
});

test('pending profile and backup metadata update once the address tx list shows confirmation', async () => {
  saveLastPublished({
    txid: TXID,
    seq: 1,
    publishedAtMs: Date.now(),
    publishedBlockHeight: 0,
    pending: true,
    snapshot: { name: 'Nick', handle: '', bio: '', emoji: '' },
  });
  saveLastContactsBackup({
    txid: 'cd'.repeat(32),
    seq: 1,
    publishedAtMs: Date.now(),
    publishedBlockHeight: 0,
    pending: true,
    contactCount: 1,
    fingerprint: 'x',
  });

  const getAddressTxs = jest.fn(async () => {
    return [
      {
        txid: TXID,
        status: { confirmed: true, block_height: 363693, block_time: 1797792090 },
      },
      {
        txid: 'cd'.repeat(32),
        status: { confirmed: false },
      },
    ];
  });

  const first = await confirmPendingPublishes({
    identity: { address: ADDRESS },
    deps: { getAddressTxs },
  });
  expect(getAddressTxs).toHaveBeenCalled();
  expect(first.changed).toBe(true);
  expect(loadLastPublished()).toMatchObject({
    txid: TXID,
    publishedBlockHeight: 363693,
    publishedAtMs: 1797792090 * 1000,
    pending: false,
  });
  expect(loadLastContactsBackup().pending).toBe(true);

  getAddressTxs.mockResolvedValue([
    {
      txid: 'cd'.repeat(32),
      status: { confirmed: true, block_height: 363700, block_time: 1797792500 },
    },
  ]);
  const second = await confirmPendingPublishes({
    identity: { address: ADDRESS },
    deps: { getAddressTxs },
  });
  expect(second.changed).toBe(true);
  expect(loadLastContactsBackup()).toMatchObject({
    publishedBlockHeight: 363700,
    pending: false,
  });
  expect(publishNeedsConfirmation(loadLastPublished())).toBe(false);
  expect(publishNeedsConfirmation(loadLastContactsBackup())).toBe(false);
});
