/**
 * UTXO lookup for a call broadcast.
 *
 * A failed, timed-out, or non-OK explorer response used to become []
 * inside fetchUtxos, and the builder then reported that the wallet had
 * no coins. An empty list is now returned only after a successful response.
 */
import { getUTXOs } from './chainExplorer';
import { stageLog } from '../phone/callDebugLog';

export const UTXO_FETCH_ATTEMPTS = 3;
export const UTXO_FETCH_TIMEOUT_MS = 8000;
const UTXO_BACKOFF_MS = [400, 800];

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchUtxos(address, networkName = 'elektron', deps = {}) {
  void networkName;
  const load = deps.getUTXOs || getUTXOs;
  const sleep = deps.sleep || defaultSleep;
  const log = deps.log || ((data) => stageLog('UTXO_FETCH', data));
  let lastError = null;
  for (let attempt = 1; attempt <= UTXO_FETCH_ATTEMPTS; attempt += 1) {
    try {
      const utxos = await load(address, { timeout: UTXO_FETCH_TIMEOUT_MS });
      const rows = (utxos || []).map((utxo) => ({
        txid: utxo.txid,
        vout: utxo.vout,
        value: utxo.value,
        status: { confirmed: utxo.confirmed },
      }));
      log({ address, attempt, status: 'ok', count: rows.length });
      return rows;
    } catch (err) {
      lastError = err;
      log({
        address,
        attempt,
        status: 'error',
        error: err?.message || 'unknown',
      });
      if (attempt < UTXO_FETCH_ATTEMPTS) await sleep(UTXO_BACKOFF_MS[attempt - 1]);
    }
  }
  throw new Error(`Wallet lookup failed (network): ${lastError?.message || 'unknown'}`);
}
