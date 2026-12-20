/**
 * Phase 1 contacts: name, address, encryption public key (pkx/pky), optional avatar.
 * Stored only in this browser as recent Pulse IDs.
 *
 * A saved contact pins (address, pkx, pky, profileSeq). A later add never
 * silently replaces that calling key, and a lower profile seq is rejected.
 */
import { normalizeAddress, sameAddressKey } from '../signaling/addressFormat';

const STORAGE_KEY = 'pulse_contacts';
const HEX_64 = /^[0-9a-fA-F]{64}$/;

function sameContact(left, right) {
  if (!left || !right) return false;
  if (normalizeAddress(left) === normalizeAddress(right)) return true;
  return sameAddressKey(left, right);
}

function pinnedKey(contact) {
  const pkx = String(contact?.pkx || '').trim().toLowerCase();
  const pky = String(contact?.pky || '').trim().toLowerCase();
  if (HEX_64.test(pkx) && HEX_64.test(pky)) return { pkx, pky };
  return null;
}

export function loadContacts() {
  try {
    const rows = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function save(rows) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  return rows;
}

export function saveContacts(rows) {
  const next = (Array.isArray(rows) ? rows : []).map((row, index) => ({
    id: row.id || `c_${Date.now().toString(36)}_${index}`,
    name: (row.name || '').trim() || `${normalizeAddress(row.address).slice(0, 8)}…`,
    address: normalizeAddress(row.address),
    pkx: (row.pkx || '').trim().toLowerCase(),
    pky: (row.pky || '').trim().toLowerCase(),
    handle: (row.handle || '').trim().slice(0, 24),
    note: (row.note || row.bio || '').trim().slice(0, 120),
    emoji: (row.emoji || '').trim().slice(0, 8),
    avatar: row.avatar || '',
    addedAt: row.addedAt || Date.now(),
    profileSeq: Number(row.profileSeq) || 0,
  })).filter((row) => row.address);
  return save(next);
}

function pinError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

export function findContactByAddress(address, rows = loadContacts()) {
  return (rows || []).find((row) => sameContact(row.address, address)) || null;
}

/**
 * Add or refresh a contact. Existing pinned keys stay put.
 * Returns the stored contact. Throws on a pin or seq conflict.
 */
export function addContact({ name, address, pkx, pky, avatar, handle, note, bio, emoji, profileSeq }) {
  const stored = normalizeAddress(address);
  const incomingKey = pinnedKey({ pkx, pky });
  const incomingSeq = Number(profileSeq) || 0;
  const rows = loadContacts();
  const existing = findContactByAddress(stored, rows);
  if (existing) {
    const pinned = pinnedKey(existing);
    if (pinned && incomingKey && (pinned.pkx !== incomingKey.pkx || pinned.pky !== incomingKey.pky)) {
      throw pinError('pinned-key', 'This contact already has a pinned calling key.');
    }
    const pinnedSeq = Number(existing.profileSeq) || 0;
    if (pinnedSeq && incomingSeq && incomingSeq < pinnedSeq) {
      throw pinError('seq-rollback', 'This profile is older than the pinned copy on this phone.');
    }
  }

  const kept = rows.filter((c) => !sameContact(c.address, stored));
  const contact = {
    id: existing?.id || `c_${Date.now().toString(36)}`,
    name: (name || existing?.name || '').trim() || `${stored.slice(0, 8)}…`,
    address: stored,
    pkx: (incomingKey?.pkx || existing?.pkx || '').trim().toLowerCase(),
    pky: (incomingKey?.pky || existing?.pky || '').trim().toLowerCase(),
    handle: (handle || existing?.handle || '').trim().slice(0, 24),
    note: (note || bio || existing?.note || '').trim().slice(0, 120),
    emoji: (emoji || existing?.emoji || '').trim().slice(0, 8),
    avatar: avatar || existing?.avatar || '',
    addedAt: existing?.addedAt || Date.now(),
    profileSeq: Math.max(Number(existing?.profileSeq) || 0, incomingSeq),
  };
  kept.unshift(contact);
  save(kept);
  return contact;
}

export function removeContact(address) {
  save(loadContacts().filter((c) => !sameContact(c.address, address)));
}

/** Shape PhoneDialer already understands (urn / image / hasKeys). */
export function toDialerContact(contact) {
  return {
    ...contact,
    urn: contact.name,
    image: contact.avatar || null,
    hasKeys: !!(contact.pkx && contact.pky),
  };
}
