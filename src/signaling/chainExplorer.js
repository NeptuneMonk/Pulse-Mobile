/**
 * Elektron explorer client.
 *
 * Speaks the mempool.space / Esplora REST shape used by
 * https://mempool.elektron-net.org/api . There is no second public chain
 * (no Blockstream, no Bitcoin mempool). A failed request fails; set
 * REACT_APP_MEMPOOL_API to your own elektron-net-mempool if you run one.
 *
 * Verified from a browser-like fetch (CORS Access-Control-Allow-Origin: *):
 *   GET  /api/v1/fees/recommended
 *   GET  /api/address/:addr
 *   GET  /api/address/:addr/utxo
 *   GET  /api/address/:addr/txs
 *   GET  /api/tx/:txid
 *   GET  /api/tx/:txid/hex
 *   POST /api/tx            (raw hex, text/plain)
 *   GET  /api/mempool
 */
import { getMempoolApiBase, getChainParams } from '../config/chain';

async function apiFetch(path, opts = {}) {
  const { timeout = 20000, ...fetchOpts } = opts;
  const url = `${getMempoolApiBase()}${path.startsWith('/') ? path : `/${path}`}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(timeout), ...fetchOpts });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    throw new Error(`Explorer HTTP ${resp.status}${detail ? `: ${detail.slice(0, 500)}` : ''}`);
  }
  return resp;
}

export async function getUTXOs(address, options = {}) {
  const timeout = options && typeof options.timeout === 'number' ? options.timeout : 30000;
  const resp = await apiFetch(`/address/${address}/utxo`, { timeout });
  const data = await resp.json();
  return (data || []).map((u) => ({
    txid: u.txid,
    vout: u.vout,
    value: u.value,
    confirmed: u.status?.confirmed || false,
  }));
}

export async function getAddressTxs(address, options = {}) {
  const timeout = options && typeof options.timeout === 'number' ? options.timeout : 8000;
  const resp = await apiFetch(`/address/${address}/txs`, { timeout });
  return resp.json();
}

export async function getRawTx(txid) {
  const resp = await apiFetch(`/tx/${txid}/hex`);
  return (await resp.text()).trim();
}

export async function broadcast(txHex) {
  const resp = await apiFetch('/tx', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: txHex,
    timeout: 30000,
  });
  return (await resp.text()).trim();
}

export async function getBalance(address, options = {}) {
  const timeout = options && typeof options.timeout === 'number' ? options.timeout : 20000;
  const resp = await apiFetch(`/address/${address}`, { timeout });
  const data = await resp.json();
  const funded = data.chain_stats?.funded_txo_sum || 0;
  const spent = data.chain_stats?.spent_txo_sum || 0;
  const mFunded = data.mempool_stats?.funded_txo_sum || 0;
  const mSpent = data.mempool_stats?.spent_txo_sum || 0;
  return {
    confirmed: funded - spent,
    unconfirmed: mFunded - mSpent,
    total: (funded - spent) + (mFunded - mSpent),
  };
}

export async function getFees() {
  const resp = await apiFetch('/v1/fees/recommended');
  return resp.json();
}

export function chainLabel() {
  return getChainParams().label;
}
