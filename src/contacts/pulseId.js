/**
 * A Pulse ID is a shareable bundle of a signaling address and an encryption
 * public key. It is text (and a QR picture of that text). No server stores it.
 *
 *   pulse://id?a=<address>&x=<pkx>&y=<pky>&n=<optional name>
 *
 * The scheme comes from src/config/brand.js so a rename stays one edit.
 */
import { APP_ID_SCHEME, PAGES_URL } from '../config/brand';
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
      note: saved.note || saved.bio || '',
      bio: saved.bio || saved.note || '',
      emoji: saved.emoji || '',
      includePublic: !!saved.includePublic,
    };
  } catch {
    return { name: loadDisplayName(), handle: '', note: '', bio: '', emoji: '', includePublic: false };
  }
}

export function savePublicCard(card) {
  const bio = (card.bio || card.note || '').trim().slice(0, 120);
  const next = {
    name: (card.name || '').trim().slice(0, 40),
    handle: (card.handle || '').trim().slice(0, 24),
    note: bio,
    bio,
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

const HEX_66 = /^[0-9a-fA-F]{66}$/;

function pagesOrigin() {
  try {
    return new URL(PAGES_URL).origin;
  } catch {
    return 'https://pulsemobile.app';
  }
}

function looksLikeAddress(value) {
  const raw = String(value || '').trim();
  return ADDRESS_TEXT.test(raw) || BECH32_TEXT.test(raw);
}

/** Bare Elektron address, the short Pulse ID. */
export function formatShortPulseId(address) {
  const normalized = normalizeAddress(address);
  return looksLikeAddress(normalized) ? normalized : '';
}

export function formatPulseColonId(address) {
  const shortId = formatShortPulseId(address);
  return shortId ? `pulse:${shortId}` : '';
}

export function formatPulseAddLink(address) {
  const shortId = formatShortPulseId(address);
  if (!shortId) return '';
  return `${pagesOrigin()}/#add=${encodeURIComponent(shortId)}`;
}

function addressFromCandidate(value) {
  const normalized = normalizeAddress(value);
  return looksLikeAddress(normalized) ? normalized : null;
}

/**
 * Parse a short Pulse ID: bare address, pulse:<address>, or
 * https://pulsemobile.app/#add=<address>. Does not change decodePulseId.
 */
export function parseShortPulseId(text) {
  const raw = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!raw) return null;

  const hashOnly = raw.match(/^#?add=([^&\s]+)/i);
  if (hashOnly) {
    let candidate = hashOnly[1];
    try { candidate = decodeURIComponent(candidate); } catch { /* keep raw */ }
    const address = addressFromCandidate(candidate);
    if (address) return { address, kind: 'short', form: 'hash' };
  }

  const bare = addressFromCandidate(raw);
  if (bare) return { address: bare, kind: 'short', form: 'bare' };

  const colon = raw.match(/^pulse:([^/?#\s]+)$/i);
  if (colon) {
    const address = addressFromCandidate(colon[1]);
    if (address) return { address, kind: 'short', form: 'pulse' };
  }

  try {
    const url = new URL(raw);
    if (url.origin === pagesOrigin() || /(^|\.)pulsemobile\.app$/i.test(url.hostname)) {
      const hash = String(url.hash || '').replace(/^#/, '');
      const params = new URLSearchParams(hash.startsWith('add=') || hash.includes('add=') ? hash : url.search.replace(/^\?/, ''));
      const fromHash = hash.match(/(?:^|&)add=([^&]+)/);
      const candidate = fromHash ? decodeURIComponent(fromHash[1]) : (params.get('add') || url.searchParams.get('add'));
      const address = addressFromCandidate(candidate);
      if (address) return { address, kind: 'short', form: 'url' };
    }
  } catch {
    /* not a URL */
  }
  return null;
}

function parseAddressPubkey(text) {
  const raw = String(text || '').trim();
  if (!raw.includes('|')) return null;
  const parts = raw.split('|').map((part) => part.trim());
  if (parts.length < 2) return null;
  const address = addressFromCandidate(parts[0]);
  if (!address) return null;
  if (parts.length >= 3 && HEX_64.test(parts[1]) && HEX_64.test(parts[2])) {
    return {
      address,
      pkx: parts[1].toLowerCase(),
      pky: parts[2].toLowerCase(),
      kind: 'legacy-pipe',
    };
  }
  if (HEX_66.test(parts[1])) {
    return {
      address,
      pubkey: parts[1].toLowerCase(),
      kind: 'legacy-pipe',
    };
  }
  return null;
}

/**
 * Parse any Pulse identity text: legacy pulse://id, address|pubkey,
 * and the short address forms. decodePulseId stays the card decoder.
 */
export function parsePulseIdInput(text) {
  const legacy = decodePulseId(text);
  if (legacy) return { ...legacy, kind: 'legacy' };
  const piped = parseAddressPubkey(unwrapPulseIdText(text));
  if (piped) return piped;
  return parseShortPulseId(text);
}
