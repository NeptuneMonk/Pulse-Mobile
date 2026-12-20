global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Buffer } from 'buffer';
import { webcrypto } from 'crypto';
import { TextDecoder, TextEncoder } from 'util';
import PulseApp from './PulseApp';
import { encryptKeyBackup } from '../storage/keyBackup';
import { getBalanceForKey } from '../signaling/addressBalance';
import { savePublicCard } from '../contacts/pulseId';
import { importIdentity, loadOrCreateIdentity } from '../storage/keys';

if (!window.Buffer) window.Buffer = Buffer;
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;
if (!global.crypto || !global.crypto.subtle) {
  global.crypto = webcrypto;
} else if (!global.crypto.getRandomValues) {
  global.crypto.getRandomValues = webcrypto.getRandomValues.bind(webcrypto);
}

const WIF_A = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';
const WIF_B = 'KwHcZJGj2U4H97CSjYERuQvU8RYMWUSUjUqt4C4DaYyLL6udseoj';
const PASSPHRASE = 'correct-horse';

const IDENTITY_A = {
  wif: WIF_A,
  address: '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD',
  changeAddress: '1ChangeAddressForAda111111111111',
  pkx: 'aa'.repeat(32),
  pky: 'bb'.repeat(32),
  privateKeyBytes: new Uint8Array(32),
};
const IDENTITY_B = {
  wif: WIF_B,
  address: '1NVYv5jmr9JRF3usPZJQmJFJhbQhrPESTP',
  changeAddress: '1ChangeAddressForBea111111111111',
  pkx: 'cc'.repeat(32),
  pky: 'dd'.repeat(32),
  privateKeyBytes: new Uint8Array(32),
};

jest.mock('../signaling/webrtcPhone', () => ({
  createCallMonitor: () => ({ connect() {}, disconnect() {} }),
  decryptCallSignal: async () => null,
}));

jest.mock('../signaling/addressBalance', () => ({
  getBalanceForKey: jest.fn(),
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

jest.mock('../storage/keys', () => ({
  loadOrCreateIdentity: jest.fn(),
  importIdentity: jest.fn(),
  exportWif: jest.fn(() => global.__pulseIdentity.wif),
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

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

async function waitFor(check, timeout = 1500) {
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
  global.__pulseIdentity = IDENTITY_A;
  loadOrCreateIdentity.mockImplementation(() => global.__pulseIdentity);
  importIdentity.mockImplementation((wif) => {
    global.__pulseIdentity = String(wif).trim() === WIF_B ? IDENTITY_B : IDENTITY_A;
    window.localStorage.setItem('pulse_signaling_wif', global.__pulseIdentity.wif);
    return global.__pulseIdentity;
  });
  savePublicCard({ name: 'Ada', handle: '', note: '', emoji: '', includePublic: true });
  getBalanceForKey.mockReset();
  getBalanceForKey.mockImplementation(async (address) => {
    if (address === IDENTITY_A.address || address === IDENTITY_A.changeAddress) {
      return { confirmed: 150000000, unconfirmed: 0, total: address === IDENTITY_A.address ? 150000000 : 0 };
    }
    return { confirmed: 0, unconfirmed: 0, total: 0 };
  });
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
});

test('Me tab shows the live Elek balance and backup controls', async () => {
  const view = renderPhone();
  await openMe(view.host);

  const credit = await waitFor(() => {
    const node = view.host.querySelector('[data-testid="me-balance"]');
    return node && node.getAttribute('data-state') === 'funded' ? node : null;
  });

  expect(view.host.querySelector('[data-testid="signal-meter"]').textContent).toMatch(/Signal:/);
  expect(credit.textContent).toMatch(/1\.5/);
  expect(credit.textContent).toMatch(/Elek/);
  expect(view.host.querySelector('[data-testid="me-save-backup"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="me-load-profile"]').textContent).toMatch(/Load profile from file/);
  expect(view.host.querySelector('[data-testid="me-refresh-balance"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="me-top-up"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="profile-display-name"]').textContent).toBe('Ada');
  await act(async () => {
    view.host.querySelector('[data-testid="edit-profile"]').click();
  });
  expect(view.host.querySelector('[aria-label="Display name"]').value).toBe('Ada');

  await act(async () => {
    view.host.querySelector('[data-testid="me-top-up"]').click();
  });
  expect(view.host.querySelector('[data-testid="me-address"]').textContent).toBe(IDENTITY_A.address);

  view.unmount();
});

test('Me tab reports a zero balance and a failed lookup without inventing a number', async () => {
  getBalanceForKey.mockResolvedValue({ confirmed: 0, unconfirmed: 0, total: 0 });
  const emptyView = renderPhone();
  await openMe(emptyView.host);
  const empty = await waitFor(() => {
    const node = emptyView.host.querySelector('[data-testid="me-balance"]');
    return node && node.getAttribute('data-state') === 'empty' ? node : null;
  });
  expect(empty.textContent).toMatch(/No Elek yet/);
  emptyView.unmount();

  getBalanceForKey.mockRejectedValue(new Error('explorer down'));
  const errorView = renderPhone();
  await openMe(errorView.host);
  const failed = await waitFor(() => {
    const node = errorView.host.querySelector('[data-testid="me-balance"]');
    return node && node.getAttribute('data-state') === 'error' ? node : null;
  });
  expect(failed.textContent).toMatch(/Credit check unavailable/);
  expect(errorView.host.querySelector('[data-testid="me-balance-error"]').textContent).toMatch(/explorer down/);
  errorView.unmount();
});

test('loading a profile from file updates Me with the restored Pulse ID and balance', async () => {
  const payload = await encryptKeyBackup(WIF_B, PASSPHRASE);
  const view = renderPhone();
  await openMe(view.host);
  await waitFor(() => view.host.querySelector('[data-testid="me-balance"][data-state="funded"]'));

  getBalanceForKey.mockImplementation(async (address) => {
    if (address === IDENTITY_B.address || address === IDENTITY_B.changeAddress) {
      return { confirmed: 250000000, unconfirmed: 0, total: address === IDENTITY_B.address ? 250000000 : 0 };
    }
    return { confirmed: 0, unconfirmed: 0, total: 0 };
  });

  await act(async () => {
    view.host.querySelector('[data-testid="me-load-profile"]').click();
  });

  const input = view.host.querySelector('[data-testid="me-profile-file"]');
  const file = new File([`${payload}\n`], 'pulse-mobile-key-backup.txt', { type: 'text/plain' });
  if (typeof file.text !== 'function') {
    file.text = async () => `${payload}\n`;
  }
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await waitFor(() => view.host.querySelector('[data-testid="me-profile-file-name"]'));

  const pass = view.host.querySelector('[data-testid="me-load-passphrase"]');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(pass, PASSPHRASE);
    pass.dispatchEvent(new Event('input', { bubbles: true }));
  });

  await act(async () => {
    view.host.querySelector('[data-testid="me-load-profile-submit"]').click();
  });

  const notice = await waitFor(() => view.host.querySelector('[data-testid="profile-load-notice"]'), 4000);
  expect(notice.textContent).toMatch(/Profile loaded/);
  expect(window.localStorage.getItem('pulse_signaling_wif')).toBe(WIF_B);
  expect(view.host.querySelector('[data-testid="tab-me"]').getAttribute('aria-current')).toBe('page');
  expect(view.host.querySelector('[data-testid="me-tab"]')).not.toBeNull();

  await act(async () => {
    view.host.querySelector('[data-testid="me-top-up"]').click();
  });
  expect(view.host.querySelector('[data-testid="me-address"]').textContent).toBe(IDENTITY_B.address);

  const raw = view.host.querySelector('[data-testid="pulse-id-card"] details');
  await act(async () => {
    raw.open = true;
  });
  expect(view.host.querySelector('[data-testid="pulse-id-card"]').textContent).toContain(IDENTITY_B.address);

  const credit = await waitFor(() => {
    const node = view.host.querySelector('[data-testid="me-balance"]');
    return node && node.getAttribute('data-state') === 'funded' && /2\.5/.test(node.textContent) ? node : null;
  });
  expect(credit.textContent).toMatch(/Elek/);

  view.unmount();
});

test('loading a profile from Advanced also lands on Me with the restored identity', async () => {
  const payload = await encryptKeyBackup(WIF_B, PASSPHRASE);
  const view = renderPhone();
  await openMe(view.host);
  await waitFor(() => view.host.querySelector('[data-testid="open-settings"]'));

  await act(async () => {
    view.host.querySelector('[data-testid="open-settings"]').click();
  });
  await waitFor(() => view.host.querySelector('[data-testid="open-advanced"]'));
  await act(async () => {
    view.host.querySelector('[data-testid="open-advanced"]').click();
  });
  const backup = await waitFor(() => view.host.querySelector('[data-testid="key-backup"]'));
  const fold = backup.closest('details');
  await act(async () => {
    fold.open = true;
  });

  const input = view.host.querySelector('[data-testid="advanced-profile-file"]');
  const file = new File([`${payload}\n`], 'pulse-mobile-key-backup.txt', { type: 'text/plain' });
  if (typeof file.text !== 'function') {
    file.text = async () => `${payload}\n`;
  }
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await waitFor(() => {
    const button = view.host.querySelector('[data-testid="advanced-load-profile-submit"]');
    return button && !button.disabled ? button : null;
  });

  const pass = view.host.querySelector('[data-testid="advanced-load-passphrase"]');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(pass, PASSPHRASE);
    pass.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    view.host.querySelector('[data-testid="advanced-load-profile-submit"]').click();
  });

  const notice = await waitFor(() => view.host.querySelector('[data-testid="profile-load-notice"]'), 4000);
  expect(notice.textContent).toMatch(/Profile loaded/);
  expect(view.host.querySelector('[data-testid="tab-me"]').getAttribute('aria-current')).toBe('page');
  await act(async () => {
    view.host.querySelector('[data-testid="me-top-up"]').click();
  });
  expect(view.host.querySelector('[data-testid="me-address"]').textContent).toBe(IDENTITY_B.address);
  view.unmount();
});
