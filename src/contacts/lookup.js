/**
 * Resolve pasted / scanned / deep-linked Pulse IDs.
 *
 * Legacy pulse://id and address|pubkey records already carry a calling key.
 * Short IDs look up a PLSP profile on Elektron and fail closed when none
 * is active. A pinned local key is never replaced by a later lookup.
 */
import { uncompressedCoords } from '../protocol/profile';
import { scanLatestProfile } from '../protocol/profileScan';
import { sameAddressKey } from '../signaling/addressFormat';
import { findContactByAddress } from './contacts';
import {
  decodePulseId,
  parsePulseIdInput,
  pulseIdFailure,
  pulseIdFailureMessage,
} from './pulseId';

export const MISSING_PROFILE_COPY = 'No active profile found for this ID. Ask them to re-publish or share their full offline ID.';
export const LOOKING_UP_COPY = 'Looking up profile...';

function previewFromRecord(record, extra = {}) {
  return {
    address: record.address,
    pkx: record.pkx,
    pky: record.pky,
    name: record.name || '',
    handle: record.handle || '',
    note: record.bio || record.note || '',
    bio: record.bio || record.note || '',
    emoji: record.emoji || '',
    profileSeq: Number(record.seq || record.profileSeq) || 0,
    ...extra,
  };
}

function pinnedConflict(existing, preview) {
  if (!existing) return null;
  const pinnedPkx = String(existing.pkx || '').trim().toLowerCase();
  const pinnedPky = String(existing.pky || '').trim().toLowerCase();
  if (pinnedPkx && pinnedPky && preview.pkx && preview.pky) {
    if (pinnedPkx !== preview.pkx || pinnedPky !== preview.pky) {
      return {
        ok: false,
        reason: 'pinned-key',
        message: 'This contact already has a pinned calling key.',
      };
    }
  }
  const pinnedSeq = Number(existing.profileSeq) || 0;
  const nextSeq = Number(preview.profileSeq) || 0;
  if (pinnedSeq && nextSeq && nextSeq < pinnedSeq) {
    return {
      ok: false,
      reason: 'seq-rollback',
      message: 'This profile is older than the pinned copy on this phone.',
    };
  }
  return null;
}

export function parseAddContactInput(text) {
  return parsePulseIdInput(text);
}

/**
 * @returns {Promise<{ ok: true, preview: object, source: string } | { ok: false, reason: string, message: string }>}
 */
export async function resolveAddContact(text, options = {}) {
  const raw = String(text || '').trim();
  if (!raw) {
    return { ok: false, reason: 'empty', message: pulseIdFailureMessage('empty') };
  }

  const parsed = parsePulseIdInput(raw);
  if (!parsed) {
    const reason = pulseIdFailure(raw);
    return { ok: false, reason, message: pulseIdFailureMessage(reason) };
  }

  const contacts = options.contacts;
  const existing = findContactByAddress(parsed.address, contacts);

  if (parsed.kind === 'legacy' || (parsed.pkx && parsed.pky && parsed.kind !== 'short')) {
    const preview = previewFromRecord({
      ...parsed,
      bio: parsed.note,
      seq: parsed.profileSeq || existing?.profileSeq || 0,
    }, { source: parsed.kind || 'legacy' });
    const conflict = pinnedConflict(existing, preview);
    if (conflict) return conflict;
    return { ok: true, preview, source: preview.source };
  }

  if (parsed.kind === 'legacy-pipe' && parsed.pubkey) {
    const coords = uncompressedCoords(parsed.pubkey);
    if (!coords) {
      return { ok: false, reason: 'bad-key', message: pulseIdFailureMessage('bad-key') };
    }
    const preview = previewFromRecord({
      address: parsed.address,
      pkx: coords.pkx,
      pky: coords.pky,
      name: existing?.name || '',
      handle: existing?.handle || '',
      bio: existing?.note || '',
      emoji: existing?.emoji || '',
      seq: existing?.profileSeq || 0,
    }, { source: 'legacy-pipe' });
    const conflict = pinnedConflict(existing, preview);
    if (conflict) return conflict;
    return { ok: true, preview, source: 'legacy-pipe' };
  }

  const scan = options.scanLatestProfile || scanLatestProfile;
  const pinnedProfileSeq = existing?.profileSeq || options.pinnedProfileSeq || null;
  const found = await scan(parsed.address, {
    pinnedProfileSeq,
    includeMempool: options.includeMempool !== false,
    fetchPage: options.fetchPage,
  });
  if (!found || found.status !== 'found' || !found.record) {
    return { ok: false, reason: 'not_found', message: MISSING_PROFILE_COPY };
  }

  const preview = previewFromRecord(found.record, {
    source: 'short',
    txid: found.txid,
    publishedBlockHeight: found.blockHeight || 0,
  });
  const conflict = pinnedConflict(existing, preview);
  if (conflict) return conflict;
  if (existing && existing.pkx && existing.pky && sameAddressKey(existing.address, preview.address)) {
    preview.pkx = existing.pkx;
    preview.pky = existing.pky;
  }
  return { ok: true, preview, source: 'short', scan: found };
}

export function isCompleteLegacyId(text) {
  return !!decodePulseId(text);
}
