/**
 * Local signaling identity.
 *
 * A single key lives in localStorage. It is not a wallet dashboard: the
 * address exists so Elektron transactions can carry encrypted SDP, and so
 * peers can encrypt answers to you. The key is unencrypted in this browser
 * profile. Export it if you need the same identity on another device.
 */
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';
import { derivePKXPKY } from '../signaling/p2fk';
import { generateNewWallet, getAddressFromWIF, getChangeAddress } from '../signaling/txBuilder';

const STORAGE_KEY = 'pulse_signaling_wif';
const ECPair = ECPairFactory(ecc);

function identityFromWif(wif) {
  const network = getBitcoinjsNetwork();
  const keyPair = ECPair.fromWIF(wif, network);
  const address = getAddressFromWIF(wif);
  const changeAddress = getChangeAddress(wif);
  const { pkx, pky } = derivePKXPKY(wif);
  return {
    wif,
    address,
    changeAddress,
    pkx,
    pky,
    privateKeyBytes: Uint8Array.from(keyPair.privateKey),
  };
}

export function loadOrCreateIdentity() {
  let wif = null;
  try { wif = localStorage.getItem(STORAGE_KEY); } catch { /* private mode */ }
  if (!wif) {
    const created = generateNewWallet();
    wif = created.wif;
    try { localStorage.setItem(STORAGE_KEY, wif); } catch { /* ignore */ }
  }
  return identityFromWif(wif);
}

export function importIdentity(wif) {
  const identity = identityFromWif(wif.trim());
  localStorage.setItem(STORAGE_KEY, identity.wif);
  return identity;
}

export function exportWif() {
  return localStorage.getItem(STORAGE_KEY) || '';
}
