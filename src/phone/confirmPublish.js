/**
 * Confirm pending PLSP / PLSB publishes from address history.
 *
 * Elektron's explorer returns HTTP 500 for GET /api/tx/:id while a tx is
 * still unconfirmed, so this reads GET /api/address/:addr/txs instead and
 * persists status.block_height / status.block_time once confirmed.
 */
import { addressForms } from '../signaling/addressFormat';
import { getAddressTxs } from '../signaling/chainExplorer';
import {
  loadLastContactsBackup,
  loadLastPublished,
  saveLastContactsBackup,
  saveLastPublished,
} from '../storage/profileState';

export const CONFIRM_POLL_MS = 25000;

export function publishNeedsConfirmation(meta) {
  if (!meta || !meta.txid) return false;
  const height = Number(meta.publishedBlockHeight);
  return !!meta.pending || !Number.isFinite(height) || height <= 0;
}

export function confirmationFromTx(tx) {
  if (!tx?.status?.confirmed) return null;
  const height = Number(tx.status.block_height);
  if (!Number.isFinite(height) || height <= 0) return null;
  const blockTime = Number(tx.status.block_time);
  return {
    publishedBlockHeight: height,
    publishedAtMs: blockTime > 0 ? blockTime * 1000 : Date.now(),
    pending: false,
  };
}

function formsForLookup(address) {
  const forms = [];
  const raw = String(address || '').trim();
  if (raw) forms.push(raw);
  try {
    for (const form of addressForms(address)) {
      if (form && !forms.includes(form)) forms.push(form);
    }
  } catch {
    /* keep the published address if the alternate form cannot be derived */
  }
  return forms;
}

export async function findAddressTx(address, txid, deps = {}) {
  const load = deps.getAddressTxs || getAddressTxs;
  const want = String(txid || '').trim().toLowerCase();
  if (!address || !want) return null;
  for (const form of formsForLookup(address)) {
    let rows = [];
    try {
      rows = await load(form);
    } catch {
      rows = [];
    }
    const hit = (Array.isArray(rows) ? rows : []).find(
      (tx) => String(tx?.txid || '').trim().toLowerCase() === want,
    );
    if (hit) return hit;
  }
  return null;
}

export async function confirmPendingPublishes({ identity, deps = {} } = {}) {
  const address = identity?.address;
  let changed = false;
  if (!address) {
    return {
      profile: loadLastPublished(),
      backup: loadLastContactsBackup(),
      changed: false,
    };
  }

  const published = loadLastPublished();
  if (publishNeedsConfirmation(published)) {
    const tx = await findAddressTx(address, published.txid, deps);
    const confirmed = confirmationFromTx(tx);
    if (confirmed) {
      saveLastPublished({ ...published, ...confirmed });
      changed = true;
    }
  }

  const backup = loadLastContactsBackup();
  if (publishNeedsConfirmation(backup)) {
    const tx = await findAddressTx(address, backup.txid, deps);
    const confirmed = confirmationFromTx(tx);
    if (confirmed) {
      saveLastContactsBackup({ ...backup, ...confirmed });
      changed = true;
    }
  }

  return {
    profile: loadLastPublished(),
    backup: loadLastContactsBackup(),
    changed,
  };
}
