/**
 * Pick coins for a call without spending an outpoint a pending tx already uses.
 * Confirmed coins come first. The explorer UTXO list can still show a confirmed
 * output after our own unconfirmed ring spends it.
 */

export function outpointId(utxo) {
  return `${utxo.txid}:${utxo.vout}`;
}

export function excludeSpent(utxos, spentIds) {
  const blocked = spentIds instanceof Set ? spentIds : new Set(spentIds || []);
  return (utxos || []).filter((utxo) => !blocked.has(outpointId(utxo)));
}

export function orderUtxos(utxos) {
  return [...(utxos || [])].sort((a, b) => {
    const aConf = a.status?.confirmed ? 1 : 0;
    const bConf = b.status?.confirmed ? 1 : 0;
    if (aConf !== bConf) return bConf - aConf;
    return (b.value || 0) - (a.value || 0);
  });
}

/** Inputs of unconfirmed transactions. Confirmed history is not a pending spend. */
export function pendingSpentIds(txs) {
  const ids = [];
  for (const tx of txs || []) {
    if (tx?.status?.confirmed) continue;
    for (const vin of tx.vin || []) {
      if (vin.txid != null && vin.vout != null) ids.push(`${vin.txid}:${vin.vout}`);
    }
  }
  return ids;
}
