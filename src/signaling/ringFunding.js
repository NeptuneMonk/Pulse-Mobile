/**
 * RING funding outputs and callee synthetic UTXOs.
 *
 * A funded RING keeps every P2FK output at 547 leptons and adds a separate
 * payment to the recipient above that dust value. Decode still keys off the
 * 547/548 markers; this module only finds the extra spendable payment so the
 * callee can spend it in the ANSW transaction before the RING confirms.
 *
 * RING_DUST matches webrtcPhone.js. Output matching uses sameAddressKey so a
 * payment to either the 1... or be1q form of our key is spendable.
 */

import { sameAddressKey } from './addressFormat';

export const RING_DUST = 547;
export const ANSW_DUST = 548;

export function isP2fkDustValue(value) {
  const amount = Number(value);
  return amount === RING_DUST || amount === ANSW_DUST;
}

/** Extra outputs on a RING must stay off the 547/548 P2FK markers. */
export function ringFundingExtraOutputs(recipientAddress, fundRecipientSats) {
  const sats = Math.floor(Number(fundRecipientSats) || 0);
  if (!recipientAddress || !(sats > RING_DUST)) return [];
  return [{ address: recipientAddress, value: sats }];
}

/**
 * Outputs on this tx that pay `myAddress` more than RING dust.
 * The 547 RING marker itself is not treated as a funding gift.
 */
export function findSpendableRingOutputs(tx, myAddress) {
  if (!tx?.txid || !myAddress) return [];
  const found = [];
  (tx.vout || []).forEach((out, vout) => {
    if (!sameAddressKey(out?.scriptpubkey_address, myAddress)) return;
    const value = Number(out.value);
    if (!Number.isFinite(value) || value <= RING_DUST) return;
    found.push({
      txid: tx.txid,
      vout,
      value,
    });
  });
  return found;
}

export function toSyntheticUtxos(outputs, rawTxHex) {
  return (outputs || []).map((out) => ({
    txid: out.txid,
    vout: out.vout,
    value: out.value,
    source: 'main',
    rawTxHex: rawTxHex || undefined,
  }));
}

export function outpointId(utxo) {
  return `${utxo.txid}:${utxo.vout}`;
}

/**
 * Drop synthetic rows whose outpoint is already in the explorer list, and
 * drop duplicate synthetic rows. The same coin must not be selected twice.
 */
export function dedupeSyntheticUtxos(explorerUtxos, syntheticUtxos) {
  const seen = new Set((explorerUtxos || []).map(outpointId));
  const kept = [];
  for (const utxo of syntheticUtxos || []) {
    if (!utxo || utxo.txid == null || utxo.vout == null) continue;
    const id = outpointId(utxo);
    if (seen.has(id)) continue;
    seen.add(id);
    kept.push(utxo);
  }
  return kept;
}

export function attachRingFunding(signal, tx, myAddress) {
  if (!signal || signal.type !== 'RING') return signal;
  const hex = typeof tx?.hex === 'string' && tx.hex
    ? tx.hex
    : (typeof tx?.rawTxHex === 'string' && tx.rawTxHex ? tx.rawTxHex : null);
  return {
    ...signal,
    rawTxHex: hex,
    fundingOutputs: findSpendableRingOutputs(tx, myAddress),
  };
}

/**
 * Build synthetic UTXOs for ANSW. Uses hex already on the signal when the
 * RING arrived as raw mempool hex; otherwise fetches hex by txid.
 */
export async function resolveRingFundingUtxos(signal, myAddress, deps = {}) {
  const attached = signal?.fundingOutputs || [];
  const rescanned = signal?.tx ? findSpendableRingOutputs(signal.tx, myAddress) : [];
  const outputs = attached.length ? attached : rescanned;
  if (!outputs.length) return [];
  let hex = signal.rawTxHex || null;
  if (!hex && signal.txid && typeof deps.getRawTx === 'function') {
    try {
      hex = await deps.getRawTx(signal.txid);
    } catch {
      hex = null;
    }
  }
  return toSyntheticUtxos(outputs, hex);
}
