/**
 * Which address form this device publishes.
 *
 * bech32: a brand-new identity created after this release. Signaling and
 * change addresses are witness v0 be1q.
 * legacy: a WIF that was already stored before the marker existed, or a
 * restored key. Those stay on 1... so a saved QR or contact does not change.
 */
export const ADDRESS_FORM_KEY = 'pulse_address_form';

function browserStorage() {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readAddressForm(storage = browserStorage()) {
  try {
    return storage?.getItem(ADDRESS_FORM_KEY) === 'bech32' ? 'bech32' : 'legacy';
  } catch {
    return 'legacy';
  }
}

export function writeAddressForm(form, storage = browserStorage()) {
  const value = form === 'bech32' ? 'bech32' : 'legacy';
  try { storage?.setItem(ADDRESS_FORM_KEY, value); } catch { /* private mode */ }
  return value;
}
