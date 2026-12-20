import { savePublicCard } from '../contacts/pulseId';
import {
  contactsBackupStatus,
  contactsFingerprint,
  loadLastPublished,
  loadProfileDraft,
  profilePublishStatus,
  publishedMetaFromScan,
  sanitizeProfileFields,
  clearRepublishSnooze,
  loadRepublishSnoozeUntilMs,
  saveLastContactsBackup,
  saveLastPublished,
  saveProfileDraft,
  saveRepublishSnoozeUntilMs,
} from './profileState';

beforeEach(() => {
  localStorage.clear();
});

test('profile draft rejects remote avatar URLs and keeps bio at 120 chars', () => {
  expect(sanitizeProfileFields({ name: 'Ada', emoji: 'https://example.com/a.png' })).toBeNull();
  const saved = saveProfileDraft({
    name: 'Ada',
    handle: 'ada',
    bio: 'x'.repeat(140),
    emoji: '📡',
  });
  expect(saved.bio).toHaveLength(120);
  expect(loadProfileDraft().name).toBe('Ada');
});

test('publish status is device only, unsaved, or published days ago', () => {
  savePublicCard({ name: 'Ada', handle: '', note: '', emoji: '', includePublic: true });
  expect(profilePublishStatus().kind).toBe('device-only');
  saveLastPublished({
    txid: 'ab'.repeat(32),
    seq: 1,
    publishedAtMs: Date.now() - 2 * 86400000,
    publishedBlockHeight: 10,
    snapshot: { name: 'Ada', handle: '', bio: '', emoji: '' },
  });
  saveProfileDraft({ name: 'Ada', handle: '', bio: '', emoji: '' }, { dirty: false, seq: 1 });
  expect(profilePublishStatus().label).toBe('Published · 2d ago');
  saveLastPublished({
    txid: 'ab'.repeat(32),
    seq: 1,
    publishedAtMs: Date.now(),
    publishedBlockHeight: 11,
    snapshot: { name: 'Ada', handle: '', bio: '', emoji: '' },
  });
  expect(profilePublishStatus().label).toBe('Published · just now');
  saveProfileDraft({ name: 'Ada Lovelace', handle: '', bio: '', emoji: '' }, { dirty: true, seq: 1 });
  expect(profilePublishStatus().label).toBe('Unsaved changes');
});

test('restore metadata is derived from a chain scan for later reminder work', () => {
  const meta = publishedMetaFromScan({
    status: 'found',
    txid: 'cd'.repeat(32),
    seq: 3,
    timestamp: 1700000000,
    blockHeight: 88,
    record: { name: 'Ada', handle: 'ada', bio: 'hi', emoji: '📡' },
    tx: { status: { confirmed: true, block_height: 88, block_time: 1700000000 } },
  });
  expect(meta).toMatchObject({
    txid: 'cd'.repeat(32),
    seq: 3,
    publishedAtMs: 1700000000 * 1000,
    publishedBlockHeight: 88,
  });
  saveLastPublished(meta);
  expect(loadLastPublished().publishedBlockHeight).toBe(88);
});

test('contacts backup status reports unsaved rows from the local fingerprint', () => {
  const contacts = [{ address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', pkx: 'aa', pky: 'bb', name: 'Ada' }];
  expect(contactsBackupStatus({ contacts }).label).toBe('1 unsaved');
  saveLastContactsBackup({
    txid: 'ee'.repeat(32),
    seq: 1,
    publishedAtMs: Date.now(),
    publishedBlockHeight: 4,
    contactCount: 1,
    fingerprint: contactsFingerprint(contacts),
  });
  expect(contactsBackupStatus({ contacts }).label).toMatch(/1 backed up · encrypted/);
});

test('re-publish snooze persists in localStorage until it is cleared', () => {
  expect(loadRepublishSnoozeUntilMs()).toBe(0);
  saveRepublishSnoozeUntilMs(1_800_000_000_000);
  expect(loadRepublishSnoozeUntilMs()).toBe(1_800_000_000_000);
  clearRepublishSnooze();
  expect(loadRepublishSnoozeUntilMs()).toBe(0);
});
