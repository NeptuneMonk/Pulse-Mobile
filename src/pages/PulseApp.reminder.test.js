global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Buffer } from 'buffer';
import { webcrypto } from 'crypto';
import { TextDecoder, TextEncoder } from 'util';
import PulseApp from './PulseApp';
import { getBalanceForKey } from '../signaling/addressBalance';
import { loadOrCreateIdentity } from '../storage/keys';
import { saveLastContactsBackup, saveLastPublished, loadRepublishSnoozeUntilMs } from '../storage/profileState';
import {
  publishContactsBackupOnChain,
  publishProfileOnChain,
} from '../phone/chainPublish';
import { fetchTipHeight } from '../protocol/tipHeight';
import { toast } from 'sonner';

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

const DAY_MS = 24 * 60 * 60 * 1000;
let monitorHandler = null;

jest.mock('../signaling/webrtcPhone', () => ({
  createCallMonitor: (_address, _network, onSignal) => {
    monitorHandler = onSignal;
    return { connect() {}, disconnect() {} };
  },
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
  fetchTipHeight: jest.fn(async () => null),
}));

jest.mock('../phone/confirmPublish', () => {
  const actual = jest.requireActual('../phone/confirmPublish');
  return {
    ...actual,
    confirmPendingPublishes: jest.fn(async () => ({ changed: false })),
  };
});

jest.mock('../phone/chainPublish', () => {
  const actual = jest.requireActual('../phone/chainPublish');
  return {
    ...actual,
    publishProfileOnChain: jest.fn(),
    publishContactsBackupOnChain: jest.fn(),
    restoreProfileFromChain: jest.fn(async () => ({ status: 'not_found' })),
    previewBackupFromChain: jest.fn(async () => ({ status: 'not_found' })),
    restoreBackupFromChain: jest.fn(),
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

function seedPublished(daysAgo, extras = {}) {
  saveLastPublished({
    txid: extras.txid || 'ab'.repeat(32),
    seq: 1,
    publishedAtMs: Date.now() - daysAgo * DAY_MS,
    publishedBlockHeight: extras.publishedBlockHeight || 0,
    snapshot: { name: 'Ada', handle: '', bio: '', emoji: '' },
  });
}

beforeEach(() => {
  window.localStorage.clear();
  monitorHandler = null;
  loadOrCreateIdentity.mockReturnValue(IDENTITY);
  getBalanceForKey.mockResolvedValue({ confirmed: 150000000, unconfirmed: 0, total: 150000000 });
  fetchTipHeight.mockResolvedValue(null);
  publishProfileOnChain.mockReset();
  publishContactsBackupOnChain.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
});

test('ok stage hides the reminder banner', async () => {
  seedPublished(12);
  const view = renderPhone();
  await waitFor(() => view.host.querySelector('[data-testid="tab-me"]'));
  expect(view.host.querySelector('[data-testid="republish-reminder-banner"]')).toBeNull();
  expect(view.host.querySelector('[data-testid="me-reminder-dot"]')).toBeNull();
  view.unmount();
});

test('remind stage shows the banner, Me dot, and Backup & Sync countdown', async () => {
  seedPublished(100);
  const view = renderPhone();
  const banner = await waitFor(() => view.host.querySelector('[data-testid="republish-reminder-banner"]'));
  expect(banner.getAttribute('data-stage')).toBe('remind');
  expect(banner.textContent).toMatch(/Keep your short Pulse ID & contact backup active/);
  expect(view.host.querySelector('[data-testid="republish-snooze"]').textContent).toBe('Remind in 5 days');
  expect(view.host.querySelector('[data-testid="me-reminder-dot"]')).not.toBeNull();
  await act(async () => {
    view.host.querySelector('[data-testid="tab-me"]').click();
  });
  expect(view.host.querySelector('[data-testid="prune-countdown-copy"]').textContent).toMatch(/days remaining/);
  expect(view.host.querySelector('[data-testid="prune-countdown-copy"]').textContent).not.toMatch(/block/i);
  view.unmount();
});

test('urgent under 5 remaining days offers Remind tomorrow', async () => {
  seedPublished(133);
  const view = renderPhone();
  const banner = await waitFor(() => view.host.querySelector('[data-testid="republish-reminder-banner"]'));
  expect(banner.getAttribute('data-stage')).toBe('urgent');
  expect(view.host.querySelector('[data-testid="republish-snooze"]').textContent).toBe('Remind tomorrow');
  view.unmount();
});

test('critical stage offers Later today and keeps the Me countdown', async () => {
  seedPublished(135);
  const view = renderPhone();
  const banner = await waitFor(() => view.host.querySelector('[data-testid="republish-reminder-banner"]'));
  expect(banner.getAttribute('data-stage')).toBe('critical');
  expect(view.host.querySelector('[data-testid="republish-snooze"]').textContent).toBe('Later today');
  await act(async () => {
    view.host.querySelector('[data-testid="republish-snooze"]').click();
  });
  expect(view.host.querySelector('[data-testid="republish-reminder-banner"]')).toBeNull();
  expect(loadRepublishSnoozeUntilMs()).toBeGreaterThan(Date.now());
  await act(async () => {
    view.host.querySelector('[data-testid="tab-me"]').click();
  });
  expect(view.host.querySelector('[data-testid="prune-countdown"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="me-reminder-dot"]')).not.toBeNull();
  view.unmount();
});

test('expired stage shows Re-publish with no snooze', async () => {
  seedPublished(140);
  const view = renderPhone();
  const banner = await waitFor(() => view.host.querySelector('[data-testid="republish-reminder-banner"]'));
  expect(banner.getAttribute('data-stage')).toBe('expired');
  expect(view.host.querySelector('[data-testid="republish-now"]').textContent).toBe('Re-publish');
  expect(view.host.querySelector('[data-testid="republish-snooze"]')).toBeNull();
  view.unmount();
});

test('snooze persists across remounts', async () => {
  seedPublished(100);
  const first = renderPhone();
  await waitFor(() => first.host.querySelector('[data-testid="republish-snooze"]'));
  await act(async () => {
    first.host.querySelector('[data-testid="republish-snooze"]').click();
  });
  expect(first.host.querySelector('[data-testid="republish-reminder-banner"]')).toBeNull();
  const until = loadRepublishSnoozeUntilMs();
  expect(until).toBeGreaterThan(Date.now() + 4 * DAY_MS);
  first.unmount();

  const second = renderPhone();
  await waitFor(() => second.host.querySelector('[data-testid="tab-me"]'));
  expect(second.host.querySelector('[data-testid="republish-reminder-banner"]')).toBeNull();
  expect(second.host.querySelector('[data-testid="me-reminder-dot"]')).not.toBeNull();
  second.unmount();
});

test('Re-publish now republishes profile and contacts, then clears the reminder', async () => {
  seedPublished(100);
  saveLastContactsBackup({
    txid: 'cd'.repeat(32),
    seq: 1,
    publishedAtMs: Date.now() - 100 * DAY_MS,
    publishedBlockHeight: 0,
    contactCount: 0,
    fingerprint: '',
  });
  publishProfileOnChain.mockImplementation(async () => {
    const meta = saveLastPublished({
      txid: '11'.repeat(32),
      seq: 2,
      publishedAtMs: Date.now(),
      publishedBlockHeight: 0,
      snapshot: { name: 'Ada', handle: '', bio: '', emoji: '' },
    });
    return { meta };
  });
  publishContactsBackupOnChain.mockImplementation(async () => {
    const meta = saveLastContactsBackup({
      txid: '22'.repeat(32),
      seq: 2,
      publishedAtMs: Date.now(),
      publishedBlockHeight: 0,
      contactCount: 0,
      fingerprint: '',
    });
    return { meta };
  });

  const view = renderPhone();
  await waitFor(() => view.host.querySelector('[data-testid="republish-now"]'));
  await act(async () => {
    view.host.querySelector('[data-testid="republish-now"]').click();
  });
  await waitFor(() => publishProfileOnChain.mock.calls.length === 1);
  expect(publishContactsBackupOnChain).toHaveBeenCalledTimes(1);
  await waitFor(() => view.host.querySelector('[data-testid="republish-reminder-banner"]') == null);
  expect(toast.success).toHaveBeenCalledWith('Active for another 137 days');
  expect(loadRepublishSnoozeUntilMs()).toBe(0);
  view.unmount();
});

test('Re-publish now with empty credit opens the Me Top up sheet', async () => {
  seedPublished(100);
  getBalanceForKey.mockResolvedValue({ confirmed: 0, unconfirmed: 0, total: 0 });
  const view = renderPhone();
  await waitFor(() => view.host.querySelector('[data-testid="republish-now"]'));
  await act(async () => {
    view.host.querySelector('[data-testid="republish-now"]').click();
  });
  await waitFor(() => view.host.querySelector('[data-testid="me-funding-address"]'));
  expect(publishProfileOnChain).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledWith('Add Signal credit to re-publish your short Pulse ID and contact backup.');
  view.unmount();
});

test('the reminder banner stays hidden during an incoming call', async () => {
  seedPublished(100);
  const view = renderPhone();
  await waitFor(() => view.host.querySelector('[data-testid="republish-reminder-banner"]'));
  await waitFor(() => typeof monitorHandler === 'function');
  await act(async () => {
    await monitorHandler({
      type: 'RING',
      txid: 'ee'.repeat(32),
      from: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
      inputAddresses: [],
    });
  });
  await waitFor(() => view.host.querySelector('[data-testid="incoming-call-alert"]'));
  expect(view.host.querySelector('[data-testid="republish-reminder-banner"]')).toBeNull();
  view.unmount();
});
