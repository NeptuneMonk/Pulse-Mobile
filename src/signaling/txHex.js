/**
 * Turn a raw Elektron transaction hex into the shape createCallMonitor
 * already understands (txid, vout value + address, vin prevout address).
 *
 * GET /api/tx/:id returns HTTP 500 for unconfirmed transactions on the
 * public explorer. GET /api/tx/:id/hex returns the raw transaction.
 * Hex does not include the previous output's address or value. For the
 * self-sent check we still compare txids this page just broadcast. For the
 * signaling-address and change-address input check, the input address is
 * derived from the scriptSig: a P2PKH scriptSig is a signature push followed
 * by a pubkey push, and the address is hash160(pubkey) with version byte 0.
 * A P2WPKH input has an empty scriptSig; the compressed pubkey is
 * witness[1], and the address is the be1q form of hash160(pubkey).
 * If neither script yields a pubkey, prevout.scriptpubkey_address is omitted
 * and only the outbound-txid check can classify the spend as ours.
 */
import * as bitcoin from 'bitcoinjs-lib';
import { Buffer } from 'buffer';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';

bitcoin.initEccLib(ecc);

function asBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  return null;
}

function isPubkey(chunk) {
  const buf = asBuffer(chunk);
  if (!buf) return false;
  if (buf.length === 33 && (buf[0] === 0x02 || buf[0] === 0x03)) return true;
  if (buf.length === 65 && buf[0] === 0x04) return true;
  return false;
}

/**
 * P2WPKH address from a witness stack. Native segwit spends put the
 * signature in witness[0] and the compressed pubkey in witness[1].
 */
export function p2wpkhAddressFromWitness(witness, network = getBitcoinjsNetwork()) {
  if (!Array.isArray(witness) || witness.length < 2) return null;
  const pub = asBuffer(witness[1]);
  if (!pub || pub.length !== 33 || (pub[0] !== 0x02 && pub[0] !== 0x03)) return null;
  try {
    return bitcoin.payments.p2wpkh({ pubkey: Buffer.from(pub), network }).address || null;
  } catch {
    return null;
  }
}

/** P2PKH address from a scriptSig pubkey, or null when the script has none. */
export function p2pkhAddressFromScriptSig(script, network = getBitcoinjsNetwork()) {
  const raw = asBuffer(script);
  if (!raw || raw.length === 0) return null;
  let chunks;
  try {
    chunks = bitcoin.script.decompile(raw);
  } catch {
    return null;
  }
  if (!chunks) return null;
  const pub = [...chunks].reverse().find((chunk) => isPubkey(chunk));
  if (!pub) return null;
  try {
    return bitcoin.payments.p2pkh({ pubkey: Buffer.from(pub), network }).address || null;
  } catch {
    return null;
  }
}

function outputAddress(script, network) {
  const raw = asBuffer(script);
  if (!raw) return null;
  try {
    return bitcoin.address.fromOutputScript(raw, network);
  } catch {
    return null;
  }
}

/**
 * @param {string} hex raw transaction hex (text/plain from /tx/:id/hex)
 * @param {string} [requestedTxid] id from /mempool/txids, used if getId fails
 */
export function txFromHex(hex, requestedTxid = null) {
  const raw = String(hex || '').trim().replace(/^0x/, '');
  const tx = bitcoin.Transaction.fromHex(raw);
  const network = getBitcoinjsNetwork();
  let txid = requestedTxid || null;
  try {
    txid = tx.getId();
  } catch { /* keep the id the mempool list gave us */ }

  const vout = tx.outs.map((out) => {
    const script = asBuffer(out.script) || Buffer.alloc(0);
    return {
      value: Number(out.value),
      scriptpubkey: script.toString('hex'),
      scriptpubkey_address: outputAddress(script, network),
    };
  });

  const vin = tx.ins.map((input) => {
    const hash = asBuffer(input.hash) || Buffer.alloc(32);
    const script = asBuffer(input.script) || Buffer.alloc(0);
    const address = p2pkhAddressFromScriptSig(script, network)
      || (script.length === 0 ? p2wpkhAddressFromWitness(input.witness, network) : null);
    return {
      txid: Buffer.from(hash).reverse().toString('hex'),
      vout: input.index,
      prevout: address ? { scriptpubkey_address: address } : {},
    };
  });

  return {
    txid,
    status: { confirmed: false },
    vin,
    vout,
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Retry only HTTP 404 and 500. Other failures return immediately.
 * The caller still leaves the id unfetched when this returns ok:false,
 * so the next 4s poll tries again.
 */
export async function fetchHexWithRetry(request, { delays = [200, 600], wait = sleep } = {}) {
  let last = { ok: false, status: 0, error: 'fetch failed' };
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    if (attempt > 0) await wait(delays[attempt - 1]);
    last = await request();
    if (last?.ok) return last;
    const status = last?.status || 0;
    if (status !== 404 && status !== 500) return last;
  }
  return last;
}
