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
import { ADDRESS_FORM_KEY, readAddressForm, writeAddressForm } from './addressForm';

const STORAGE_KEY = 'pulse_signaling_wif';
const ECPair = ECPairFactory(ecc);

function identityFromWif(wif) {
  const network = getBitcoinjsNetwork();
  const keyPair = ECPair.fromWIF(wif, network);
  const form = readAddressForm();
  const address = getAddressFromWIF(wif, 'elektron', form);
  const changeAddress = getChangeAddress(wif);
  const { pkx, pky } = derivePKXPKY(wif);
  return {
    wif,
    address,
    changeAddress,
    addressForm: form,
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
    writeAddressForm('bech32');
  } else {
    let marked = null;
    try { marked = localStorage.getItem(ADDRESS_FORM_KEY); } catch { /* private mode */ }
    // A WIF stored before this marker existed was published as 1....
    if (marked !== 'bech32' && marked !== 'legacy') writeAddressForm('legacy');
  }
  return identityFromWif(wif);
}

export function importIdentity(wif) {
  // A WIF does not record which form was published. Identities from before
  // this release were 1..., so a restore stays on that form unless this
  // device is already publishing bech32 for the same stored key.
  let current = null;
  try { current = localStorage.getItem(STORAGE_KEY); } catch { /* private mode */ }
  const keepBech32 = readAddressForm() === 'bech32' && current && current === wif.trim();
  if (!keepBech32) writeAddressForm('legacy');
  const identity = identityFromWif(wif.trim());
  localStorage.setItem(STORAGE_KEY, identity.wif);
  return identity;
}

export function exportWif() {
  return localStorage.getItem(STORAGE_KEY) || '';
}
