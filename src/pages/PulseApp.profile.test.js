global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Buffer } from 'buffer';
import { webcrypto } from 'crypto';
import { TextDecoder, TextEncoder } from 'util';
import PulseApp from './PulseApp';
import { getBalanceForKey } from '../signaling/addressBalance';
import { loadOrCreateIdentity } from '../storage/keys';
import { saveProfileDraft, saveLastPublished } from '../storage/profileState';
import { addContact, loadContacts } from '../contacts/contacts';
import { resolveAddContact } from '../contacts/lookup';
import {
  previewBackupFromChain,
  publishContactsBackupOnChain,
  publishProfileOnChain,
  restoreBackupFromChain,
  restoreProfileFromChain,
} from '../phone/chainPublish';
import { MISSING_PROFILE_COPY } from '../contacts/lookup';
import { importIdentity } from '../storage/keys';
import { encryptKeyBackup } from '../storage/keyBackup';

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
  fetchTipHeight: jest.fn(async () => null),
}));

jest.mock('../phone/confirmPublish', () => {
  const actual = jest.requireActual('../phone/confirmPublish');
  return {
    ...actual,
    confirmPendingPublishes: jest.fn(async () => ({ changed: false })),
  };
});

jest.mock('../contacts/lookup', () => {
  const actual = jest.requireActual('../contacts/lookup');
  return {
    ...actual,
    resolveAddContact: jest.fn(),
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

async function openMe(host) {
  await waitFor(() => host.querySelector('[data-testid="tab-me"]'));
  await act(async () => {
    host.querySelector('[data-testid="tab-me"]').click();
  });
}

function setHash(hash) {
  window.history.replaceState({}, '', `/${hash}`);
}

beforeEach(() => {
  window.localStorage.clear();
  setHash('');
  loadOrCreateIdentity.mockReturnValue(IDENTITY);
  getBalanceForKey.mockResolvedValue({ confirmed: 150000000, unconfirmed: 0, total: 150000000 });
  resolveAddContact.mockReset();
  publishProfileOnChain.mockReset();
  publishContactsBackupOnChain.mockReset();
  previewBackupFromChain.mockReset();
  restoreBackupFromChain.mockReset();
  restoreProfileFromChain.mockReset();
  restoreProfileFromChain.mockResolvedValue({ status: 'not_found' });
  previewBackupFromChain.mockResolvedValue({ status: 'not_found' });
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
});

test('Me shows a device-only profile card and Save locally does not publish', async () => {
  saveProfileDraft({ name: 'Ada', handle: 'ada', bio: 'Hello', emoji: '📡' }, { dirty: false });
  const view = renderPhone();
  await openMe(view.host);
  expect(view.host.querySelector('[data-testid="profile-display-name"]').textContent).toBe('Ada');
  expect(view.host.querySelector('[data-testid="profile-status-pill"]').textContent).toBe('Device only');
  expect(view.host.querySelector('[data-testid="publish-to-unlock"]').textContent).toMatch(/short, clickable Pulse ID/);

  await act(async () => {
    view.host.querySelector('[data-testid="edit-profile"]').click();
  });
  expect(view.host.querySelector('[data-testid="profile-privacy-note"]').textContent).toMatch(/137-day pruning/);
  const name = view.host.querySelector('[data-testid="edit-display-name"]');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(name, 'Ada Lovelace');
    name.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    view.host.querySelector('[data-testid="save-locally"]').click();
  });
  expect(publishProfileOnChain).not.toHaveBeenCalled();
  expect(view.host.querySelector('[data-testid="profile-display-name"]').textContent).toBe('Ada Lovelace');
  view.unmount();
});

test('Save & Publish broadcasts only after a tap and empty credit routes to Top up', async () => {
  const view = renderPhone();
  await openMe(view.host);
  await waitFor(() => view.host.querySelector('[data-testid="me-balance"][data-state="funded"]'));
  publishProfileOnChain.mockResolvedValue({
    meta: {
      txid: 'ab'.repeat(32),
      seq: 1,
      publishedAtMs: Date.now(),
      publishedBlockHeight: 0,
      pending: true,
      snapshot: { name: 'Ada', handle: '', bio: '', emoji: '' },
    },
  });

  await act(async () => {
    view.host.querySelector('[data-testid="edit-profile"]').click();
  });
  await act(async () => {
    view.host.querySelector('[data-testid="save-and-publish"]').click();
  });
  await waitFor(() => publishProfileOnChain.mock.calls.length === 1);
  expect(view.host.querySelector('[data-testid="profile-publish-notice"]').textContent).toMatch(/pending confirmation/);
  view.unmount();

  getBalanceForKey.mockResolvedValue({ confirmed: 0, unconfirmed: 0, total: 0 });
  const empty = renderPhone();
  await openMe(empty.host);
  await waitFor(() => empty.host.querySelector('[data-testid="me-balance"][data-state="empty"]'));
  await act(async () => {
    empty.host.querySelector('[data-testid="edit-profile"]').click();
  });
  expect(empty.host.querySelector('[data-testid="save-and-publish"]').textContent).toMatch(/Needs Signal credit/);
  await act(async () => {
    empty.host.querySelector('[data-testid="save-and-publish"]').click();
  });
  expect(publishProfileOnChain).toHaveBeenCalledTimes(1);
  expect(empty.host.querySelector('[data-testid="me-funding-address"]')).not.toBeNull();
  empty.unmount();
});

test('a published profile shares the short add link and QR target', async () => {
  saveProfileDraft({ name: 'Ada', handle: '', bio: '', emoji: '' }, { dirty: false, seq: 1 });
  saveLastPublished({
    txid: 'ab'.repeat(32),
    seq: 1,
    publishedAtMs: Date.now(),
    publishedBlockHeight: 12,
    snapshot: { name: 'Ada', handle: '', bio: '', emoji: '' },
  });
  const view = renderPhone();
  await openMe(view.host);
  expect(view.host.querySelector('[data-testid="short-pulse-id"]').textContent).toBe(`pulse:${IDENTITY.address}`);
  expect(view.host.querySelector('[data-testid="short-pulse-id"]').getAttribute('href')).toBe(
    `https://pulsemobile.app/#add=${IDENTITY.address}`,
  );
  expect(view.host.querySelector('[data-testid="copy-pulse-id"]').textContent).toMatch(/Copy link/);
  expect(view.host.querySelector('[data-testid="show-full-offline-id"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="profile-status-pill"]').textContent).toMatch(/Published/);
  view.unmount();
});

test('#add= opens the Add Contact preview after a short ID lookup', async () => {
  resolveAddContact.mockResolvedValue({
    ok: true,
    preview: {
      address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
      pkx: '11'.repeat(32),
      pky: '22'.repeat(32),
      name: 'Bea',
      handle: 'bea',
      bio: 'Hi',
      emoji: '🎧',
      profileSeq: 2,
    },
  });
  setHash('#add=1BoatSLRHtKNngkdXEeobR76b53LETtpyT');
  const view = renderPhone();
  const preview = await waitFor(() => view.host.querySelector('[data-testid="resolved-profile-preview"]'));
  expect(preview.textContent).toMatch(/Bea/);
  expect(view.host.querySelector('[data-testid="preview-short-address"]').textContent).toBe('1BoatSLRHtKNngkdXEeobR76b53LETtpyT');
  await act(async () => {
    view.host.querySelector('[data-testid="confirm-add-contact"]').click();
  });
  expect(loadContacts()[0]).toMatchObject({
    address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
    profileSeq: 2,
    pkx: '11'.repeat(32),
  });
  view.unmount();
});

test('short ID lookup shows Looking up then fail-closed copy when no profile exists', async () => {
  let release;
  resolveAddContact.mockImplementation(() => new Promise((resolve) => {
    release = () => resolve({ ok: false, reason: 'not_found', message: MISSING_PROFILE_COPY });
  }));
  const view = renderPhone();
  await waitFor(() => view.host.querySelector('[data-testid="toggle-add"]'));
  await act(async () => {
    view.host.querySelector('[data-testid="toggle-add"]').click();
  });
  const paste = view.host.querySelector('[data-testid="paste-pulse-id"]');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(paste, 'pulse:1BoatSLRHtKNngkdXEeobR76b53LETtpyT');
    paste.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    view.host.querySelector('[data-testid="lookup-pulse-id"]').click();
  });
  expect(view.host.querySelector('[data-testid="looking-up-profile"]').textContent).toMatch(/Looking up profile/);
  await act(async () => {
    release();
  });
  const error = await waitFor(() => view.host.querySelector('[data-testid="add-contact-error"]'));
  expect(error.textContent).toBe(MISSING_PROFILE_COPY);
  view.unmount();
});

test('Backup & Sync keeps file controls, previews public vs encrypted, and restores without dropping local contacts', async () => {
  addContact({
    name: 'Local',
    address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
    pkx: '11'.repeat(32),
    pky: '22'.repeat(32),
  });
  const view = renderPhone();
  await waitFor(() => view.host.querySelector('[data-testid="contacts-unsaved-pill"]'));
  expect(view.host.querySelector('[data-testid="contacts-unsaved-pill"]').textContent).toMatch(/1 contacts not backed up · Sync/);

  await openMe(view.host);
  await waitFor(() => view.host.querySelector('[data-testid="me-balance"][data-state="funded"]'));
  expect(view.host.querySelector('[data-testid="me-backup-sync"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="me-save-backup"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="me-load-profile"]').textContent).toMatch(/Load profile from file/);
  expect(view.host.querySelector('[data-testid="file-backup-distinction"]').textContent).toMatch(/137-day chain pruning/);

  await act(async () => {
    view.host.querySelector('[data-testid="publish-updates"]').click();
  });
  expect(view.host.querySelector('[data-testid="publish-preview-public"]').textContent).toBeTruthy();
  expect(view.host.querySelector('[data-testid="publish-preview-encrypted"]').textContent).toMatch(/AES-256-GCM|encrypted/);
  expect(publishProfileOnChain).not.toHaveBeenCalled();
  expect(publishContactsBackupOnChain).not.toHaveBeenCalled();

  previewBackupFromChain.mockResolvedValue({
    status: 'found',
    contactCount: 2,
    updatedAtMs: Date.now() - 86400000,
    olderThanLocal: true,
    backup: { contacts: [] },
    meta: { txid: 'cd'.repeat(32), seq: 1, publishedAtMs: Date.now(), publishedBlockHeight: 9 },
  });
  restoreBackupFromChain.mockResolvedValue({
    status: 'found',
    contacts: loadContacts(),
    preview: { contactCount: 2 },
  });
  await act(async () => {
    view.host.querySelector('[data-testid="restore-from-chain"]').click();
  });
  const summary = await waitFor(() => view.host.querySelector('[data-testid="restore-backup-summary"]'));
  expect(summary.textContent).toMatch(/2 contacts/);
  expect(view.host.querySelector('[data-testid="restore-older-warning"]')).not.toBeNull();
  await act(async () => {
    view.host.querySelector('[data-testid="confirm-restore-chain"]').click();
  });
  await waitFor(() => restoreBackupFromChain.mock.calls.length === 1);
  expect(loadContacts()[0].name).toBe('Local');
  view.unmount();
});

test('loading a profile with fewer local contacts offers a one-tap chain backup restore', async () => {
  const WIF_B = 'KwHcZJGj2U4H97CSjYERuQvU8RYMWUSUjUqt4C4DaYyLL6udseoj';
  importIdentity.mockImplementation(() => ({
    ...IDENTITY,
    wif: WIF_B,
    address: '1NVYv5jmr9JRF3usPZJQmJFJhbQhrPESTP',
  }));
  previewBackupFromChain.mockResolvedValue({
    status: 'found',
    contactCount: 3,
    updatedAtMs: Date.now(),
    olderThanLocal: false,
    backup: { contacts: [{ name: 'Bea' }, { name: 'Cy' }, { name: 'Di' }] },
    meta: { txid: 'ee'.repeat(32), seq: 2, publishedAtMs: Date.now(), publishedBlockHeight: 20 },
  });
  restoreBackupFromChain.mockResolvedValue({
    status: 'found',
    contacts: [],
    preview: { contactCount: 3 },
  });

  const payload = await encryptKeyBackup(WIF_B, 'correct-horse');
  const view = renderPhone();
  await openMe(view.host);
  await act(async () => {
    view.host.querySelector('[data-testid="me-load-profile"]').click();
  });
  const input = view.host.querySelector('[data-testid="me-profile-file"]');
  const file = new File([`${payload}\n`], 'pulse-mobile-key-backup.txt', { type: 'text/plain' });
  if (typeof file.text !== 'function') file.text = async () => `${payload}\n`;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await waitFor(() => view.host.querySelector('[data-testid="me-profile-file-name"]'));
  const pass = view.host.querySelector('[data-testid="me-load-passphrase"]');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(pass, 'correct-horse');
    pass.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    view.host.querySelector('[data-testid="me-load-profile-submit"]').click();
  });
  const banner = await waitFor(() => view.host.querySelector('[data-testid="chain-backup-banner"]'), 4000);
  expect(banner.textContent).toMatch(/Found an encrypted contacts backup on-chain \(3 contacts\)/);
  await act(async () => {
    view.host.querySelector('[data-testid="chain-backup-restore"]').click();
  });
  await waitFor(() => restoreBackupFromChain.mock.calls.length === 1);
  view.unmount();
});

test('edit profile rejects a remote avatar URL', async () => {
  const view = renderPhone();
  await openMe(view.host);
  await act(async () => {
    view.host.querySelector('[data-testid="edit-profile"]').click();
  });
  const emoji = view.host.querySelector('[data-testid="edit-emoji"]');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(emoji, 'https://example.com/a.png');
    emoji.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    view.host.querySelector('[data-testid="save-locally"]').click();
  });
  expect(view.host.querySelector('[data-testid="edit-profile-sheet"]')).not.toBeNull();
  view.unmount();
});
