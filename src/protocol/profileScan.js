/**
 * Explorer scanner for PLSP profiles and PLSB contacts backups.
 *
 * Uses GET /api/address/:addr/txs with ?after_txid= pagination (10 txs per
 * page, newest first). Elektron's explorer 404s /txs/chain/:txid, so that
 * path is not used. Scanning covers both 1... and be1q forms of the key.
 */
import { getMempoolApiBase } from '../config/chain';
import { addressForms, sameAddressKey } from '../signaling/addressFormat';
import { txFromHex } from '../signaling/txHex';
import { extractOpReturnPayload, recordMagic } from './opReturn';
import { decodeProfilePayload, verifyProfileRecord } from './profile';
import { decryptContactsBackup } from './contactsBackup';

export const EXPLORER_PAGE_SIZE = 10;
export const EXPLORER_PAGE_CAP = 40;

export function addressTxsPageUrl(address, afterTxid = null) {
  const base = `${getMempoolApiBase()}/address/${encodeURIComponent(address)}/txs`;
  if (!afterTxid) return base;
  return `${base}?after_txid=${encodeURIComponent(afterTxid)}`;
}

export function isConfirmedTx(tx) {
  return !!tx?.status?.confirmed;
}

export function isMempoolTx(tx) {
  return !tx?.status?.confirmed;
}

async function defaultFetchPage(address, afterTxid, { timeout = 15000 } = {}) {
  const url = addressTxsPageUrl(address, afterTxid);
  const resp = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    throw new Error(`Explorer HTTP ${resp.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
  }
  const data = await resp.json();
  return Array.isArray(data) ? data : [];
}

function normalizeTx(tx) {
  if (!tx) return null;
  if (tx.vout && tx.vin) return tx;
  if (typeof tx.hex === 'string') {
    try {
      return { ...txFromHex(tx.hex, tx.txid), status: tx.status || { confirmed: false } };
    } catch {
      return null;
    }
  }
  return tx;
}

function spendsFrom(tx, address) {
  const vins = tx?.vin || [];
  return vins.some((vin) => sameAddressKey(vin?.prevout?.scriptpubkey_address, address));
}

function betterRecord(current, candidate) {
  if (!current) return candidate;
  if (candidate.seq !== current.seq) return candidate.seq > current.seq ? candidate : current;
  const candHeight = Number(candidate.blockHeight) || 0;
  const curHeight = Number(current.blockHeight) || 0;
  if (candHeight !== curHeight) return candidate.blockHeight > current.blockHeight ? candidate : current;
  const candTime = Number(candidate.timestamp) || 0;
  const curTime = Number(current.timestamp) || 0;
  return candTime >= curTime ? candidate : current;
}

async function collectAddressTxs(address, { fetchPage, pageCap, includeMempool }) {
  const seen = new Set();
  const rows = [];
  for (const form of addressForms(address)) {
    let after = null;
    for (let page = 0; page < pageCap; page += 1) {
      const batch = await fetchPage(form, after);
      if (!batch.length) break;
      for (const raw of batch) {
        const tx = normalizeTx(raw);
        if (!tx?.txid || seen.has(tx.txid)) continue;
        seen.add(tx.txid);
        if (!includeMempool && !isConfirmedTx(tx)) continue;
        rows.push(tx);
      }
      after = batch[batch.length - 1]?.txid || null;
      if (!after || batch.length < EXPLORER_PAGE_SIZE) break;
    }
  }
  return rows;
}

function notFound() {
  return { status: 'not_found', record: null };
}

/**
 * Scan for the latest valid PLSP profile.
 * Fail closed with { status: 'not_found' } when none exist.
 */
export async function scanLatestProfile(address, options = {}) {
  const fetchPage = options.fetchPage || defaultFetchPage;
  const pageCap = options.pageCap || EXPLORER_PAGE_CAP;
  const includeMempool = !!options.includeMempool;
  const pinnedProfileSeq = options.pinnedProfileSeq ?? null;
  let best = null;
  try {
    const txs = await collectAddressTxs(address, { fetchPage, pageCap, includeMempool });
    for (const tx of txs) {
      if (!spendsFrom(tx, address)) continue;
      const payload = extractOpReturnPayload(tx);
      if (!payload || recordMagic(payload) !== 'PLSP') continue;
      const decoded = decodeProfilePayload(payload);
      if (!decoded) continue;
      const verified = verifyProfileRecord(decoded, address, { tx, pinnedProfileSeq });
      if (!verified.ok) continue;
      best = betterRecord(best, {
        seq: verified.record.seq,
        timestamp: verified.record.timestamp,
        blockHeight: tx.status?.block_height || 0,
        txid: tx.txid,
        record: verified.record,
        tx,
      });
    }
  } catch {
    return notFound();
  }
  if (!best) return notFound();
  return { status: 'found', ...best };
}

/**
 * Scan for the latest valid PLSB backup. Requires the identity private key
 * so AES-GCM can authenticate and decrypt. Fail closed when none exist.
 */
export async function scanLatestBackup(address, privateKey, options = {}) {
  const fetchPage = options.fetchPage || defaultFetchPage;
  const pageCap = options.pageCap || EXPLORER_PAGE_CAP;
  const includeMempool = !!options.includeMempool;
  let best = null;
  try {
    const txs = await collectAddressTxs(address, { fetchPage, pageCap, includeMempool });
    for (const tx of txs) {
      if (!spendsFrom(tx, address)) continue;
      const payload = extractOpReturnPayload(tx);
      if (!payload || recordMagic(payload) !== 'PLSB') continue;
      const decoded = await decryptContactsBackup({ privateKey, address, payload });
      if (!decoded) continue;
      best = betterRecord(best, {
        seq: decoded.seq,
        timestamp: decoded.updatedAt,
        blockHeight: tx.status?.block_height || 0,
        txid: tx.txid,
        record: decoded,
        tx,
      });
    }
  } catch {
    return notFound();
  }
  if (!best) return notFound();
  return { status: 'found', ...best };
}

/** Optional helper: keep only unconfirmed rows from an already-fetched list. */
export function filterMempoolTxs(txs) {
  return (Array.isArray(txs) ? txs : []).filter(isMempoolTx);
}
