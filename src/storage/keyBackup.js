/**
 * Passphrase-encrypted signaling-key backup.
 * File, paste, and QR are the same string. Web Crypto only.
 *
 * pulse-key:1:<iterations>:<salt>:<iv>:<ciphertext>
 */
const ITERATIONS = 150000;

function bytesToB64Url(bytes) {
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64UrlToBytes(text) {
  const pad = text.length % 4 === 0 ? '' : '='.repeat(4 - (text.length % 4));
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(passphrase, salt, iterations) {
  const base = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptKeyBackup(wif, passphrase) {
  if (!passphrase || passphrase.length < 8) {
    throw new Error('Use a passphrase of at least 8 characters');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, ITERATIONS);
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(wif),
  ));
  return ['pulse-key', '1', String(ITERATIONS), bytesToB64Url(salt), bytesToB64Url(iv), bytesToB64Url(cipher)].join(':');
}

export async function decryptKeyBackup(payload, passphrase) {
  const parts = String(payload || '').trim().split(':');
  if (parts.length !== 6 || parts[0] !== 'pulse-key' || parts[1] !== '1') {
    throw new Error('That is not a Pulse Mobile key backup');
  }
  const iterations = Number(parts[2]);
  if (!Number.isFinite(iterations) || iterations < 10000) {
    throw new Error('That backup is not readable');
  }
  if (!passphrase) throw new Error('Enter the passphrase for this backup');
  try {
    const key = await deriveKey(passphrase, b64UrlToBytes(parts[3]), iterations);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64UrlToBytes(parts[4]) },
      key,
      b64UrlToBytes(parts[5]),
    );
    return new TextDecoder().decode(plain);
  } catch (err) {
    if (err && /not a Pulse|not readable|passphrase for this/.test(err.message || '')) throw err;
    throw new Error('Wrong passphrase, or the backup was damaged');
  }
}

export function downloadKeyBackup(payload) {
  const blob = new Blob([`${payload}\n`], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'pulse-mobile-key-backup.txt';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
