/**
 * Fetch mempool transactions that this monitor has not successfully fetched yet.
 * A txid is not remembered until the raw hex fetch succeeds. A failure leaves it
 * unfetched so the next poll tries again. This module does not claim the
 * handled-signal record; the caller does that only after it has the body.
 */

export async function fetchUnseenMempoolTxs({
  ids,
  fetched,
  inflight,
  fetchTx,
  concurrency = 4,
  cap = 20,
}) {
  const unseen = [];
  for (const id of ids || []) {
    if (!id || fetched.has(id) || inflight.has(id)) continue;
    unseen.push(id);
  }
  const batch = unseen.slice(0, Math.max(0, cap));
  const errors = [];
  const txs = [];
  let fetchedNow = 0;
  let cursor = 0;

  async function worker() {
    while (cursor < batch.length) {
      const id = batch[cursor];
      cursor += 1;
      inflight.add(id);
      try {
        const result = await fetchTx(id);
        if (!result || result.ok === false || !result.tx?.txid) {
          errors.push({
            txid: id,
            status: result?.status || 0,
            error: result?.error || `HTTP ${result?.status || 0}`,
          });
          continue;
        }
        fetched.add(result.tx.txid);
        fetchedNow += 1;
        txs.push(result.tx);
      } catch (e) {
        errors.push({ txid: id, status: 0, error: e?.message || 'fetch failed' });
      } finally {
        inflight.delete(id);
      }
    }
  }

  const workers = Math.min(concurrency, batch.length);
  if (workers > 0) await Promise.all(Array.from({ length: workers }, () => worker()));

  let stillUnseen = 0;
  for (const id of ids || []) {
    if (id && !fetched.has(id) && !inflight.has(id)) stillUnseen += 1;
  }
  return {
    newTxids: stillUnseen,
    fetched: fetchedNow,
    attempted: batch.length,
    errors,
    txs,
  };
}
