/**
 * A Pulse ID is a shareable bundle of a signaling address and an encryption
 * public key. It is text (and a QR picture of that text). No server stores it.
 *
 *   pulse://id?a=<address>&x=<pkx>&y=<pky>&n=<optional name>
 *
 * The scheme comes from src/config/brand.js so a rename stays one edit.
 */
import { APP_ID_SCHEME } from '../config/brand';

const HEX_64 = /^[0-9a-fA-F]{64}$/;
const NAME_KEY = 'pulse_display_name';

export function loadDisplayName() {
  try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; }
}

export function saveDisplayName(name) {
  try { localStorage.setItem(NAME_KEY, name); } catch { /* ignore */ }
}

export function encodePulseId({ address, pkx, pky, name }) {
  const params = new URLSearchParams();
  params.set('a', address);
  params.set('x', pkx);
  params.set('y', pky);
  if (name && name.trim()) params.set('n', name.trim());
  return `${APP_ID_SCHEME}://id?${params.toString()}`;
}

export function decodePulseId(text) {
  const raw = (text || '').trim();
  if (!raw) return null;

  if (raw.startsWith('{')) {
    try {
      const json = JSON.parse(raw);
      return normalize(json.a || json.address, json.x || json.pkx, json.y || json.pky, json.n || json.name);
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
  );
}

function normalize(address, pkx, pky, name) {
  const a = (address || '').trim();
  const x = (pkx || '').trim().toLowerCase();
  const y = (pky || '').trim().toLowerCase();
  if (!a || !HEX_64.test(x) || !HEX_64.test(y)) return null;
  return {
    address: a,
    pkx: x,
    pky: y,
    name: (name || '').trim(),
  };
}
