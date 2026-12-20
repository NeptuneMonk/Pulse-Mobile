/**
 * A Pulse ID is a shareable bundle of a signaling address and an encryption
 * public key. It is text (and a QR picture of that text). No server stores it.
 *
 *   pulse://id?a=<address>&x=<pkx>&y=<pky>&n=<optional name>
 *
 * The scheme comes from src/config/brand.js so a rename stays one edit.
 */
import { APP_ID_SCHEME } from '../config/brand';
import { normalizeAddress } from '../signaling/addressFormat';

const HEX_64 = /^[0-9a-fA-F]{64}$/;
const NAME_KEY = 'pulse_display_name';
const PUBLIC_KEY = 'pulse_public_card';

export function loadPublicCard() {
  try {
    const saved = JSON.parse(localStorage.getItem(PUBLIC_KEY) || '{}');
    return {
      name: saved.name || loadDisplayName(),
      handle: saved.handle || '',
      note: saved.note || '',
      emoji: saved.emoji || '',
      includePublic: !!saved.includePublic,
    };
  } catch {
    return { name: loadDisplayName(), handle: '', note: '', emoji: '', includePublic: false };
  }
}

export function savePublicCard(card) {
  const next = {
    name: (card.name || '').trim().slice(0, 40),
    handle: (card.handle || '').trim().slice(0, 24),
    note: (card.note || '').trim().slice(0, 80),
    emoji: (card.emoji || '').trim().slice(0, 8),
    includePublic: !!card.includePublic,
  };
  try { localStorage.setItem(PUBLIC_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  saveDisplayName(next.name);
  return next;
}

export function loadDisplayName() {
  try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; }
}

export function saveDisplayName(name) {
  try { localStorage.setItem(NAME_KEY, name); } catch { /* ignore */ }
}

export function encodePulseId({ address, pkx, pky, name, handle, note, emoji, includePublic = false }) {
  const params = new URLSearchParams();
  params.set('a', address);
  params.set('x', pkx);
  params.set('y', pky);
  if (includePublic) {
    if (name && name.trim()) params.set('n', name.trim().slice(0, 40));
    if (handle && handle.trim()) params.set('h', handle.trim().slice(0, 24));
    if (note && note.trim()) params.set('m', note.trim().slice(0, 80));
    if (emoji && String(emoji).trim()) params.set('av', String(emoji).trim().slice(0, 8));
  }
  return `${APP_ID_SCHEME}://id?${params.toString()}`;
}

const ADDRESS_TEXT = /^[1-9A-HJ-NP-Za-km-z]{26,62}$/;
const BECH32_TEXT = /^be1[02-9ac-hj-np-z]{6,87}$/i;

/**
 * The card encodes pulse://id?a=&x=&y=. A scan may also hand back that same
 * link with surrounding text, or only the signaling address.
 */
export function unwrapPulseIdText(text) {
  const raw = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!raw) return '';
  const scheme = `${APP_ID_SCHEME}://`;
  const at = raw.toLowerCase().indexOf(scheme);
  if (at >= 0) return raw.slice(at).split(/\s/)[0];
  return raw;
}

export function decodePulseId(text) {
  const raw = unwrapPulseIdText(text);
  if (!raw) return null;

  if (raw.startsWith('{')) {
    try {
      const json = JSON.parse(raw);
      return normalize(
        json.a || json.address,
        json.x || json.pkx,
        json.y || json.pky,
        json.n || json.name,
        json.h || json.handle,
        json.m || json.note,
        json.av || json.emoji,
      );
    } catch {
      return null;
    }
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_ID_SCHEME}:`) return null;
  return normalize(
    url.searchParams.get('a'),
    url.searchParams.get('x'),
    url.searchParams.get('y'),
    url.searchParams.get('n'),
    url.searchParams.get('h'),
    url.searchParams.get('m'),
    url.searchParams.get('av'),
  );
}

/** null when the text is a complete Pulse ID. Otherwise a short reason code. */
export function pulseIdFailure(text) {
  const raw = unwrapPulseIdText(text);
  if (!raw) return 'empty';
  if (decodePulseId(raw)) return null;
  if (ADDRESS_TEXT.test(raw) || BECH32_TEXT.test(raw)) return 'address-only';
  try {
    const url = new URL(raw);
    if (url.protocol === `${APP_ID_SCHEME}:`) {
      if (!url.searchParams.get('x') || !url.searchParams.get('y')) return 'address-only';
      return 'bad-key';
    }
  } catch {
    /* not a URL */
  }
  return 'not-a-pulse-id';
}

export function pulseIdFailureMessage(reason) {
  switch (reason) {
    case 'empty':
      return 'That QR was empty.';
    case 'address-only':
      return 'This QR is only an address. A Pulse ID needs the pulse://id link with the public key.';
    case 'bad-key':
      return 'That QR has a Pulse ID link, but the public key is not valid.';
    default:
      return 'That QR is not a Pulse ID.';
  }
}

function normalize(address, pkx, pky, name, handle, note, emoji) {
  const a = normalizeAddress(address);
  const x = (pkx || '').trim().toLowerCase();
  const y = (pky || '').trim().toLowerCase();
  if (!a || !HEX_64.test(x) || !HEX_64.test(y)) return null;
  return {
    address: a,
    pkx: x,
    pky: y,
    name: (name || '').trim().slice(0, 40),
    handle: (handle || '').trim().slice(0, 24),
    note: (note || '').trim().slice(0, 80),
    emoji: (emoji || '').trim().slice(0, 8),
  };
}
