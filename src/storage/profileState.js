/**
 * Local profile draft plus the last on-chain publish / contacts-backup
 * metadata. PR 3 reads `{ txid, seq, publishedAtMs, publishedBlockHeight }`
 * for the 90-day reminder; this module only stores and derives it.
 */
import {
  loadPublicCard,
  savePublicCard,
} from '../contacts/pulseId';
import { PROFILE_BIO_MAX, PROFILE_EMOJI_MAX, PROFILE_HANDLE_MAX, PROFILE_NAME_MAX } from '../protocol/profile';

const PROFILE_KEY = 'pulse_profile_state';
const PUBLISH_KEY = 'pulse_last_published';
const BACKUP_KEY = 'pulse_last_contacts_backup';
const SNOOZE_KEY = 'pulse_republish_snooze_until';
const REMOTE_URL = /^https?:\/\//i;

function clip(value, max) {
  return String(value || '').trim().slice(0, max);
}

function hasRemoteUrl(value) {
  return REMOTE_URL.test(String(value || '').trim());
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

export function sanitizeProfileFields(input = {}) {
  const emoji = clip(input.emoji, PROFILE_EMOJI_MAX);
  if (hasRemoteUrl(emoji) || hasRemoteUrl(input.avatar) || hasRemoteUrl(input.image)) {
    return null;
  }
  const bio = clip(input.bio != null ? input.bio : input.note, PROFILE_BIO_MAX);
  return {
    name: clip(input.name, PROFILE_NAME_MAX),
    handle: clip(input.handle, PROFILE_HANDLE_MAX),
    bio,
    note: bio,
    emoji,
  };
}

export function loadProfileDraft() {
  const card = loadPublicCard();
  const saved = readJson(PROFILE_KEY, {});
  const fields = sanitizeProfileFields({
    name: saved.name || card.name,
    handle: saved.handle || card.handle,
    bio: saved.bio || saved.note || card.note,
    emoji: saved.emoji || card.emoji,
  }) || { name: '', handle: '', bio: '', note: '', emoji: '' };
  return {
    ...fields,
    seq: Number(saved.seq) || 0,
    dirty: !!saved.dirty,
  };
}

export function saveProfileDraft(input, { dirty = true, seq = null } = {}) {
  const fields = sanitizeProfileFields(input);
  if (!fields) {
    const err = new Error('Profile avatars must be an emoji. Remote image URLs are not allowed.');
    err.code = 'remote-avatar';
    throw err;
  }
  const current = loadProfileDraft();
  const next = {
    ...fields,
    seq: seq == null ? current.seq : Number(seq) || 0,
    dirty: !!dirty,
  };
  writeJson(PROFILE_KEY, next);
  savePublicCard({
    name: fields.name,
    handle: fields.handle,
    note: fields.bio,
    emoji: fields.emoji,
    includePublic: true,
  });
  return next;
}

export function loadLastPublished() {
  const saved = readJson(PUBLISH_KEY, null);
  if (!saved || !saved.txid) return null;
  return {
    txid: String(saved.txid),
    seq: Number(saved.seq) || 0,
    publishedAtMs: Number(saved.publishedAtMs) || 0,
    publishedBlockHeight: Number(saved.publishedBlockHeight) || 0,
    snapshot: saved.snapshot && typeof saved.snapshot === 'object'
      ? sanitizeProfileFields(saved.snapshot)
      : null,
    pending: !!saved.pending,
  };
}

export function saveLastPublished(meta) {
  if (!meta || !meta.txid) {
    try { localStorage.removeItem(PUBLISH_KEY); } catch { /* ignore */ }
    return null;
  }
  const next = {
    txid: String(meta.txid),
    seq: Number(meta.seq) || 0,
    publishedAtMs: Number(meta.publishedAtMs) || Date.now(),
    publishedBlockHeight: Number(meta.publishedBlockHeight) || 0,
    snapshot: meta.snapshot ? sanitizeProfileFields(meta.snapshot) : null,
    pending: !!meta.pending,
  };
  writeJson(PUBLISH_KEY, next);
  return next;
}

export function publishedMetaFromScan(scan) {
  if (!scan || scan.status !== 'found') return null;
  const blockTime = Number(scan.tx?.status?.block_time);
  const publishedAtMs = blockTime > 0
    ? blockTime * 1000
    : (Number(scan.timestamp) > 1e12 ? Number(scan.timestamp) : Number(scan.timestamp) * 1000) || Date.now();
  return {
    txid: scan.txid,
    seq: Number(scan.seq) || Number(scan.record?.seq) || 0,
    publishedAtMs,
    publishedBlockHeight: Number(scan.blockHeight) || Number(scan.tx?.status?.block_height) || 0,
    snapshot: scan.record ? sanitizeProfileFields({
      name: scan.record.name,
      handle: scan.record.handle,
      bio: scan.record.bio,
      emoji: scan.record.emoji,
    }) : null,
    pending: !scan.tx?.status?.confirmed,
  };
}

export function loadLastContactsBackup() {
  const saved = readJson(BACKUP_KEY, null);
  if (!saved || !saved.txid) return null;
  return {
    txid: String(saved.txid),
    seq: Number(saved.seq) || 0,
    publishedAtMs: Number(saved.publishedAtMs) || 0,
    publishedBlockHeight: Number(saved.publishedBlockHeight) || 0,
    contactCount: Number(saved.contactCount) || 0,
    fingerprint: String(saved.fingerprint || ''),
    pending: !!saved.pending,
  };
}

export function saveLastContactsBackup(meta) {
  if (!meta || !meta.txid) {
    try { localStorage.removeItem(BACKUP_KEY); } catch { /* ignore */ }
    return null;
  }
  const next = {
    txid: String(meta.txid),
    seq: Number(meta.seq) || 0,
    publishedAtMs: Number(meta.publishedAtMs) || Date.now(),
    publishedBlockHeight: Number(meta.publishedBlockHeight) || 0,
    contactCount: Number(meta.contactCount) || 0,
    fingerprint: String(meta.fingerprint || ''),
    pending: !!meta.pending,
  };
  writeJson(BACKUP_KEY, next);
  return next;
}

export function contactsFingerprint(contacts) {
  return (Array.isArray(contacts) ? contacts : [])
    .map((row) => [
      String(row?.address || '').trim().toLowerCase(),
      String(row?.pkx || '').trim().toLowerCase(),
      String(row?.pky || '').trim().toLowerCase(),
      String(row?.name || '').trim(),
      String(row?.handle || '').trim(),
      String(row?.note || '').trim(),
      String(row?.emoji || '').trim(),
      Number(row?.profileSeq) || 0,
    ].join('|'))
    .sort()
    .join('\n');
}

export function daysAgo(fromMs, nowMs = Date.now()) {
  const start = Number(fromMs) || 0;
  if (!start) return 0;
  return Math.max(0, Math.floor((nowMs - start) / 86400000));
}

export function profileFieldsEqual(left, right) {
  const a = sanitizeProfileFields(left || {}) || {};
  const b = sanitizeProfileFields(right || {}) || {};
  return a.name === b.name && a.handle === b.handle && a.bio === b.bio && a.emoji === b.emoji;
}

export function profilePublishStatus({ draft = loadProfileDraft(), published = loadLastPublished(), nowMs = Date.now() } = {}) {
  if (!published) {
    return { kind: 'device-only', label: 'Device only' };
  }
  const snapshot = published.snapshot || {};
  const unsaved = draft.dirty || !profileFieldsEqual(draft, snapshot);
  if (unsaved) {
    return { kind: 'unsaved', label: 'Unsaved changes' };
  }
  const days = daysAgo(published.publishedAtMs, nowMs);
  const ageLabel = days === 0 ? 'just now' : `${days}d ago`;
  return {
    kind: published.pending ? 'pending' : 'published',
    label: published.pending ? 'Published · pending' : `Published · ${ageLabel}`,
    days,
    txid: published.txid,
  };
}

export function contactsBackupStatus({
  contacts = [],
  backup = loadLastContactsBackup(),
  nowMs = Date.now(),
} = {}) {
  const count = Array.isArray(contacts) ? contacts.length : 0;
  const fingerprint = contactsFingerprint(contacts);
  if (!backup) {
    return {
      kind: count ? 'unsaved' : 'empty',
      unsavedCount: count,
      label: count ? `${count} unsaved` : 'None backed up',
    };
  }
  if (fingerprint !== backup.fingerprint) {
    return {
      kind: 'unsaved',
      unsavedCount: count,
      label: `${count} unsaved`,
    };
  }
  const days = daysAgo(backup.publishedAtMs, nowMs);
  const ageLabel = backup.pending ? 'pending' : (days === 0 ? 'just now' : `${days}d ago`);
  return {
    kind: backup.pending ? 'pending' : 'backed-up',
    unsavedCount: 0,
    label: `${backup.contactCount || count} backed up · encrypted · ${ageLabel}`,
    days,
    txid: backup.txid,
  };
}

export function nextProfileSeq(published = loadLastPublished(), draft = loadProfileDraft()) {
  return Math.max(Number(published?.seq) || 0, Number(draft?.seq) || 0) + 1;
}

export function nextBackupSeq(backup = loadLastContactsBackup()) {
  return (Number(backup?.seq) || 0) + 1;
}

export function loadRepublishSnoozeUntilMs() {
  try {
    const raw = localStorage.getItem(SNOOZE_KEY);
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function saveRepublishSnoozeUntilMs(untilMs) {
  const value = Number(untilMs) || 0;
  try {
    if (value > 0) localStorage.setItem(SNOOZE_KEY, String(value));
    else localStorage.removeItem(SNOOZE_KEY);
  } catch { /* ignore */ }
  return value > 0 ? value : 0;
}

export function clearRepublishSnooze() {
  return saveRepublishSnoozeUntilMs(0);
}
