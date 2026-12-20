/**
 * Phase 1 contacts: name, address, encryption public key (pkx/pky), optional avatar.
 * Stored only in this browser as recent Pulse IDs.
 */
import { normalizeAddress, sameAddressKey } from '../signaling/addressFormat';

const STORAGE_KEY = 'pulse_contacts';

function sameContact(left, right) {
  if (!left || !right) return false;
  if (normalizeAddress(left) === normalizeAddress(right)) return true;
  return sameAddressKey(left, right);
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

export function addContact({ name, address, pkx, pky, avatar, handle, note, emoji }) {
  const stored = normalizeAddress(address);
  const rows = loadContacts().filter((c) => !sameContact(c.address, stored));
  const contact = {
    id: `c_${Date.now().toString(36)}`,
    name: (name || '').trim() || `${stored.slice(0, 8)}…`,
    address: stored,
    pkx: (pkx || '').trim().toLowerCase(),
    pky: (pky || '').trim().toLowerCase(),
    handle: (handle || '').trim().slice(0, 24),
    note: (note || '').trim().slice(0, 80),
    emoji: (emoji || '').trim().slice(0, 8),
    avatar: avatar || '',
    addedAt: Date.now(),
  };
  rows.unshift(contact);
  save(rows);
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
