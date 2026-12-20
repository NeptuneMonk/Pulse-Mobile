/**
 * Explicit on-chain profile publish and encrypted contacts backup.
 *
 * Builds PLSP / PLSB self-spend transactions and broadcasts only when the
 * caller asks. Tests must inject broadcastTx so this module never posts a
 * real transaction during `npm test`.
 */
import { Buffer } from 'buffer';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';
import { addressForms } from '../signaling/addressFormat';
import { getRawTx } from '../signaling/chainExplorer';
import { broadcastTx } from '../signaling/txBuilder';
import { fetchUtxos } from '../signaling/utxoFetch';
import { encryptContactsBackup, mergeRestoredContacts } from '../protocol/contactsBackup';
import { buildBackupTx, buildProfileTx } from '../protocol/dataTx';
import {
  encodeProfilePayload,
  signProfileRecord,
} from '../protocol/profile';
import { scanLatestBackup, scanLatestProfile } from '../protocol/profileScan';
import { loadContacts, saveContacts } from '../contacts/contacts';
import {
  contactsFingerprint,
  loadLastContactsBackup,
  loadLastPublished,
  loadProfileDraft,
  nextBackupSeq,
  nextProfileSeq,
  publishedMetaFromScan,
  saveLastContactsBackup,
  saveLastPublished,
  saveProfileDraft,
} from '../storage/profileState';

const ECPair = ECPairFactory(ecc);

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

export function identityKeyMaterial(identity) {
  const network = getBitcoinjsNetwork();
  const keyPair = ECPair.fromWIF(String(identity.wif || '').trim(), network);
  return {
    privateKey: Buffer.from(keyPair.privateKey),
    pubkey: Buffer.from(keyPair.publicKey).toString('hex'),
  };
}

export async function loadPublishUtxos(identity, deps = {}) {
  const loadUtxos = deps.fetchUtxos || fetchUtxos;
  const loadRaw = deps.getRawTx || getRawTx;
  const forms = addressForms(identity.address);
  const seen = new Set();
  const rows = [];
  for (const address of forms) {
    let utxos = [];
    try {
      utxos = await loadUtxos(address);
    } catch {
      utxos = [];
    }
    for (const utxo of utxos || []) {
      const id = `${utxo.txid}:${utxo.vout}`;
      if (seen.has(id)) continue;
      seen.add(id);
      let rawTxHex = utxo.rawTxHex || utxo.nonWitnessUtxoHex || '';
      if (!rawTxHex) {
        rawTxHex = await loadRaw(utxo.txid);
      }
      rows.push({
        txid: utxo.txid,
        vout: utxo.vout,
        value: utxo.value,
        address,
        rawTxHex,
      });
    }
  }
  return rows;
}

function requireBroadcast(deps) {
  if (typeof deps.broadcastTx === 'function') return deps.broadcastTx;
  if (process.env.NODE_ENV === 'test') {
    throw fail('test-broadcast', 'Tests must inject broadcastTx and must not post a real transaction.');
  }
  return broadcastTx;
}

export async function publishProfileOnChain({ identity, profile, seq, deps = {} }) {
  const fields = profile || loadProfileDraft();
  const nextSeq = seq || nextProfileSeq();
  const { privateKey, pubkey } = identityKeyMaterial(identity);
  const record = signProfileRecord({
    address: identity.address,
    pubkey,
    name: fields.name,
    handle: fields.handle,
    bio: fields.bio || fields.note,
    emoji: fields.emoji,
    seq: nextSeq,
    timestamp: Math.floor(Date.now() / 1000),
  }, privateKey);
  const payload = encodeProfilePayload(record);
  const utxos = deps.utxos || await loadPublishUtxos(identity, deps);
  let built;
  try {
    built = buildProfileTx({
      wif: identity.wif,
      payload,
      utxos,
      publishedAddress: identity.address,
    });
  } catch (err) {
    if (err.code === 'insufficient-funds') {
      throw fail('insufficient-funds', err.message);
    }
    throw err;
  }
  const broadcast = requireBroadcast(deps);
  const sent = await broadcast(built.txHex);
  const txid = sent?.txid || built.txid;
  const publishedAtMs = Date.now();
  saveProfileDraft(fields, { dirty: false, seq: nextSeq });
  const meta = saveLastPublished({
    txid,
    seq: nextSeq,
    publishedAtMs,
    publishedBlockHeight: 0,
    snapshot: fields,
    pending: true,
  });
  return { ...built, txid, record, meta, pending: true };
}

export async function publishContactsBackupOnChain({ identity, contacts, seq, deps = {} }) {
  const rows = contacts || loadContacts();
  const nextSeq = seq || nextBackupSeq();
  const { privateKey } = identityKeyMaterial(identity);
  const encrypted = await encryptContactsBackup({
    privateKey,
    address: identity.address,
    seq: nextSeq,
    contacts: rows,
  });
  const utxos = deps.utxos || await loadPublishUtxos(identity, deps);
  let built;
  try {
    built = buildBackupTx({
      wif: identity.wif,
      payload: encrypted.payload,
      utxos,
      publishedAddress: identity.address,
    });
  } catch (err) {
    if (err.code === 'insufficient-funds') {
      throw fail('insufficient-funds', err.message);
    }
    throw err;
  }
  const broadcast = requireBroadcast(deps);
  const sent = await broadcast(built.txHex);
  const txid = sent?.txid || built.txid;
  const meta = saveLastContactsBackup({
    txid,
    seq: nextSeq,
    publishedAtMs: Date.now(),
    publishedBlockHeight: 0,
    contactCount: rows.length,
    fingerprint: contactsFingerprint(rows),
    pending: true,
  });
  return { ...built, txid, meta, pending: true };
}

export async function restoreProfileFromChain({ identity, deps = {} }) {
  const scanProfile = deps.scanLatestProfile || scanLatestProfile;
  const found = await scanProfile(identity.address, {
    includeMempool: true,
    fetchPage: deps.fetchPage,
  });
  if (!found || found.status !== 'found') {
    return { status: 'not_found', profile: null, meta: null };
  }
  const meta = publishedMetaFromScan(found);
  saveLastPublished(meta);
  const draft = saveProfileDraft({
    name: found.record.name,
    handle: found.record.handle,
    bio: found.record.bio,
    emoji: found.record.emoji,
  }, { dirty: false, seq: found.seq });
  return { status: 'found', profile: draft, meta, scan: found };
}

export async function previewBackupFromChain({ identity, deps = {} }) {
  const scanBackup = deps.scanLatestBackup || scanLatestBackup;
  const { privateKey } = identityKeyMaterial(identity);
  const found = await scanBackup(identity.address, privateKey, {
    includeMempool: true,
    fetchPage: deps.fetchPage,
  });
  if (!found || found.status !== 'found') {
    return { status: 'not_found', backup: null };
  }
  const local = deps.contacts || loadContacts();
  const updatedAt = Number(found.record?.updatedAt) || Number(found.timestamp) || 0;
  const updatedAtMs = updatedAt > 1e12 ? updatedAt : updatedAt * 1000;
  const localNewest = local.reduce((max, row) => Math.max(max, Number(row.addedAt) || 0), 0);
  return {
    status: 'found',
    backup: found.record,
    scan: found,
    contactCount: (found.record.contacts || []).length,
    updatedAtMs,
    olderThanLocal: !!(localNewest && updatedAtMs && updatedAtMs < localNewest),
    meta: {
      txid: found.txid,
      seq: found.seq,
      publishedAtMs: updatedAtMs || Date.now(),
      publishedBlockHeight: found.blockHeight || 0,
    },
  };
}

export async function restoreBackupFromChain({ identity, preview, deps = {} }) {
  const resolved = preview && preview.status === 'found'
    ? preview
    : await previewBackupFromChain({ identity, deps });
  if (!resolved || resolved.status !== 'found') {
    return { status: 'not_found', contacts: loadContacts() };
  }
  const local = deps.contacts || loadContacts();
  const merged = mergeRestoredContacts(local, resolved.backup.contacts || []);
  const saved = saveContacts(merged);
  saveLastContactsBackup({
    ...resolved.meta,
    contactCount: (resolved.backup.contacts || []).length,
    fingerprint: contactsFingerprint(saved),
    pending: false,
  });
  return { status: 'found', contacts: saved, preview: resolved };
}

export async function refreshPublishedMetaFromChain({ identity, deps = {} }) {
  const scanProfile = deps.scanLatestProfile || scanLatestProfile;
  const scanBackup = deps.scanLatestBackup || scanLatestBackup;
  const profile = await scanProfile(identity.address, { includeMempool: true, fetchPage: deps.fetchPage });
  if (profile?.status === 'found') {
    saveLastPublished(publishedMetaFromScan(profile));
  }
  try {
    const { privateKey } = identityKeyMaterial(identity);
    const backup = await scanBackup(identity.address, privateKey, { includeMempool: true, fetchPage: deps.fetchPage });
    if (backup?.status === 'found') {
      const updatedAt = Number(backup.record?.updatedAt) || 0;
      saveLastContactsBackup({
        txid: backup.txid,
        seq: backup.seq,
        publishedAtMs: updatedAt > 1e12 ? updatedAt : updatedAt * 1000,
        publishedBlockHeight: backup.blockHeight || 0,
        contactCount: (backup.record.contacts || []).length,
        fingerprint: contactsFingerprint(backup.record.contacts || []),
        pending: !backup.tx?.status?.confirmed,
      });
    }
  } catch {
    /* backup scan is optional during metadata refresh */
  }
  return {
    profile: loadLastPublished(),
    backup: loadLastContactsBackup(),
  };
}

export function creditNeeded(balance) {
  if (balance == null || balance === '') return false;
  return !(Number(balance) > 0);
}
