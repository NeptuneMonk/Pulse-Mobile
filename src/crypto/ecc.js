/**
 * ECC adapter for bitcoinjs-lib v7 and ecpair.
 * Uses @bitcoin-js/tiny-secp256k1-asmjs (pure ASM.js, no WASM) for maximum
 * cross-browser compatibility including mobile Safari and older devices.
 *
 * This replaces the previous custom adapter built on @noble/secp256k1 which
 * had xOnlyPointAddTweak initialization failures on some mobile browsers.
 */
import * as tinysecp from '@bitcoin-js/tiny-secp256k1-asmjs';

/**
 * tiny-secp256k1 accepts Uint8Array only. Jest's Buffer is not one, and
 * ecpair's startup check passes Buffer.from(...). Copy those bytes across.
 * A real Uint8Array, including the browser Buffer, is passed through.
 */
function asBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value && typeof value === 'object' && typeof value.length === 'number') {
    return Uint8Array.from(value);
  }
  return value;
}

export const ecc = new Proxy(tinysecp, {
  get(target, prop, receiver) {
    const value = Reflect.get(target, prop, receiver);
    if (typeof value !== 'function') return value;
    return (...args) => value.apply(target, args.map(asBytes));
  },
});
