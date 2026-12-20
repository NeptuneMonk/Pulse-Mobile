global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Buffer } from 'buffer';
import { webcrypto } from 'crypto';
import { TextDecoder, TextEncoder } from 'util';
import PulseApp from './PulseApp';
import { getBalanceForKey } from '../signaling/addressBalance';
import { loadOrCreateIdentity } from '../storage/keys';
import { saveLastPublished, saveProfileDraft, loadLastPublished, profilePublishStatus } from '../storage/profileState';
import { getAddressTxs } from '../signaling/chainExplorer';

if (!window.Buffer) window.Buffer = Buffer;
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;
if (!global.crypto || !global.crypto.subtle) {
  global.crypto = webcrypto;
}

const IDENTITY = {
  wif: 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH',
  address: '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD',
  changeAddress: '1ChangeAddressForAda111111111111',
  pkx: 'aa'.repeat(32),
  pky: 'bb'.repeat(32),
  privateKeyBytes: new Uint8Array(32),
};

const TXID = '6da72b804722dd92e96b2646dc00fa9ae6eb84f15f30c22017215124e773d419';

jest.mock('../signaling/webrtcPhone', () => ({
  createCallMonitor: () => ({ connect() {}, disconnect() {} }),
  decryptCallSignal: async () => null,
}));

jest.mock('../signaling/addressBalance', () => ({
  getBalanceForKey: jest.fn(),
}));

jest.mock('../storage/keys', () => ({
  loadOrCreateIdentity: jest.fn(),
  importIdentity: jest.fn(),
  exportWif: jest.fn(() => 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH'),
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

jest.mock('../protocol/profileScan', () => ({
  scanLatestProfile: jest.fn(async () => ({ status: 'not_found', record: null })),
  scanLatestBackup: jest.fn(async () => ({ status: 'not_found', record: null })),
}));

jest.mock('../protocol/tipHeight', () => ({
  fetchTipHeight: jest.fn(async () => 363800),
}));

jest.mock('../signaling/chainExplorer', () => {
  const actual = jest.requireActual('../signaling/chainExplorer');
  return {
    ...actual,
    getAddressTxs: jest.fn(async () => []),
    getBalance: jest.fn(async () => ({ confirmed: 0, unconfirmed: 0, total: 0 })),
  };
});

function renderPhone() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(<PulseApp />);
  });
  return {
    host,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

async function waitFor(check, timeout = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = check();
    if (value) return value;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  throw new Error('Timed out waiting for UI');
}

async function openMe(host) {
  await waitFor(() => host.querySelector('[data-testid="tab-me"]'));
  await act(async () => {
    host.querySelector('[data-testid="tab-me"]').click();
  });
}

beforeEach(() => {
  window.localStorage.clear();
  loadOrCreateIdentity.mockReturnValue(IDENTITY);
  getBalanceForKey.mockResolvedValue({ confirmed: 150000000, unconfirmed: 0, total: 150000000 });
  getAddressTxs.mockReset();
  getAddressTxs.mockResolvedValue([]);
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
});

test('published profile status is a clickable Elektron explorer link', async () => {
  saveProfileDraft({ name: 'Ada', handle: '', bio: '', emoji: '' }, { dirty: false, seq: 1 });
  saveLastPublished({
    txid: TXID,
    seq: 1,
    publishedAtMs: Date.now() - 2 * 86400000,
    publishedBlockHeight: 363693,
    pending: false,
    snapshot: { name: 'Ada', handle: '', bio: '', emoji: '' },
  });
  const view = renderPhone();
  await openMe(view.host);
  const pill = view.host.querySelector('[data-testid="profile-status-pill"]');
  expect(pill.tagName).toBe('A');
  expect(pill.getAttribute('href')).toBe(`https://mempool.elektron-net.org/tx/${TXID}`);
  expect(pill.getAttribute('target')).toBe('_blank');
  expect(pill.getAttribute('rel')).toBe('noopener noreferrer');
  expect(pill.textContent).toBe('Published · 2d ago');
  const syncLink = view.host.querySelector('[data-testid="sync-profile-status-link"]');
  expect(syncLink.getAttribute('href')).toBe(`https://mempool.elektron-net.org/tx/${TXID}`);
  view.unmount();
});

test('Published pending becomes just now after address history confirms the tx', async () => {
  saveProfileDraft({ name: 'Ada', handle: '', bio: '', emoji: '' }, { dirty: false, seq: 1 });
  saveLastPublished({
    txid: TXID,
    seq: 1,
    publishedAtMs: Date.now(),
    publishedBlockHeight: 0,
    pending: true,
    snapshot: { name: 'Ada', handle: '', bio: '', emoji: '' },
  });
  let release;
  const pendingTxs = new Promise((resolve) => {
    release = () => resolve([
      {
        txid: TXID,
        status: { confirmed: true, block_height: 363693, block_time: Math.floor(Date.now() / 1000) },
      },
    ]);
  });
  getAddressTxs.mockImplementation(() => pendingTxs);

  const view = renderPhone();
  await openMe(view.host);
  expect(view.host.querySelector('[data-testid="profile-status-pill"]').textContent).toBe('Published · pending');
  await waitFor(() => typeof release === 'function');
  await act(async () => {
    release();
  });
  await waitFor(() => view.host.querySelector('[data-testid="profile-status-pill"]').textContent === 'Published · just now');
  expect(loadLastPublished()).toMatchObject({
    txid: TXID,
    publishedBlockHeight: 363693,
    pending: false,
  });
  expect(profilePublishStatus().label).toBe('Published · just now');
  expect(getAddressTxs).toHaveBeenCalled();
  expect(getAddressTxs.mock.calls.some((call) => String(call[0]).includes('/tx/'))).toBe(false);
  view.unmount();
});
