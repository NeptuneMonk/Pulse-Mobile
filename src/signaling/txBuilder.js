/**
 * Client-side Elektron transaction builder for P2FK call signaling.
 *
 * Extracted from Cthulhu frontend/src/utils/txBuilder.js (buildAndBroadcast
 * and the address helpers it and the signaling key use). Wallet send,
 * multi-send, and pending-history UI helpers were not copied.
 *
 * Elektron reuses Bitcoin's P2PKH version byte (0) and WIF version (128).
 * Network object and API base URL come from src/config/chain.js.
 * Amounts are leptons (1 Elek = 1e8 leptons), the same integer scale as satoshis.
 *
 * Cthulhu's platform treasury tax is not part of Pulse Mobile. getTreasuryAddress
 * returns null. RING/ANSW already pass a non-546 dust value, which skipped
 * that tax in the original builder, so phone transactions are unchanged.
 */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getRawTx as explorerGetRawTx, broadcast as explorerBroadcast, getAddressTxs } from './chainExplorer';
import { excludeSpent, orderUtxos, pendingSpentIds } from './utxoSelect';
import { loadSpentOutpoints, rememberSpentOutpoints } from './spentOutpoints';
import { explainBroadcastError } from './broadcastError';
import { stageLog } from '../phone/callDebugLog';
import { fetchUtxos } from './utxoFetch';
import { getBitcoinjsNetwork } from '../config/chain';
import { addressesFromPubkey } from './addressFormat';
import { readAddressForm } from '../storage/addressForm';

/** Published form of one key. Uncompressed keys have no be1q address. */
export function addressForForm(forms, form = readAddressForm()) {
  if (form === 'bech32' && forms?.p2wpkh) return forms.p2wpkh;
  return forms?.p2pkh || null;
}

/**
 * Leftover ELEK returns to the published signaling address.
 * Callers look up that address (and its 1.../be1q sibling), so remaining
 * credit stays visible. The derived changeAddress is still spent when old
 * coins sit there; those spends sweep back onto the published key.
 */
export function publishedChangeAddress(publishedAddress) {
  return publishedAddress || null;
}

/**
 * Change must stay off the P2FK dust markers. decodeCallSignal treats every
 * 547/548 output as a payload address, so a dust-valued change output would
 * append extra bytes after the sender. Those rare leftovers become fee.
 */
export function shouldCreateChangeOutput(change, dustAmount) {
  const amount = Number(change);
  const dust = Number(dustAmount);
  if (!Number.isFinite(amount) || !Number.isFinite(dust)) return false;
  if (amount <= dust) return false;
  if (amount === 546 || amount === 547 || amount === 548) return false;
  return true;
}

const ECPair = ECPairFactory(ecc);
bitcoin.initEccLib(ecc);

const DUST_AMOUNT = 546;

const BOTH_NETWORKS = [getBitcoinjsNetwork(), bitcoin.networks.bitcoin, bitcoin.networks.testnet];

function parseWIFForNetwork(wif, targetNetwork) {
  const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const cleanWif = wif.split('').filter(c => BASE58.includes(c)).join('');
  const parsed = ECPair.fromWIF(cleanWif, BOTH_NETWORKS);
  return ECPair.fromPrivateKey(parsed.privateKey, { network: targetNetwork, compressed: parsed.compressed });
}

async function getTreasuryAddress(_networkName) {
  return null;
}

/**
 * Derive a deterministic change address from the main key.
 * SHA256(privateKey || "p2fk-change") → child private key → P2PKH address.
 * This is always recoverable from the main WIF.
 */
function deriveChangeKeyPair(keyPair, network) {
  const tag = Buffer.from('p2fk-change', 'utf-8');
  const seed = Buffer.concat([keyPair.privateKey, tag]);
  // bitcoin.crypto.sha256 returns Uint8Array; wrap in Buffer for ECPair compatibility
  const childPrivKey = Buffer.from(bitcoin.crypto.sha256(seed));
  return ECPair.fromPrivateKey(childPrivKey, { network, compressed: true });
}

/**
 * Derive the primary address from a WIF key (client-side, no backend needed).
 */
export function getAddressFromWIF(wif, networkName = 'elektron', form = readAddressForm()) {
  void networkName;
  const network = getBitcoinjsNetwork();
  const keyPair = parseWIFForNetwork(wif, network);
  return addressForForm(addressesFromPubkey(keyPair.publicKey, network), form);
}

/**
 * Generate a brand-new random wallet (client-side, no server).
 * Returns { wif, address } for the given network.
 */
export function generateNewWallet(networkName = 'elektron') {
  void networkName;
  const network = getBitcoinjsNetwork();
  const keyPair = ECPair.makeRandom({ network });
  const wif = keyPair.toWIF();
  const forms = addressesFromPubkey(keyPair.publicKey, network);
  const address = addressForForm(forms, 'bech32');
  return { wif, address, form: 'bech32' };
}


/**
 * Derive the deterministic change address from a WIF key.
 * Exported so wallet hooks can include it in balance calculations.
 * Also persists the change address in localStorage for balance lookups without WIF.
 */
export function getChangeAddress(wif, networkName = 'elektron') {
  void networkName;
  const network = getBitcoinjsNetwork();
  const keyPair = parseWIFForNetwork(wif, network);
  const form = readAddressForm();
  const mainAddr = addressForForm(addressesFromPubkey(keyPair.publicKey, network), form);
  const changeKP = deriveChangeKeyPair(keyPair, network);
  const changeAddr = addressForForm(addressesFromPubkey(changeKP.publicKey, network), form);
  // Persist for balance lookups without WIF. The key stays the published main address.
  try { localStorage.setItem(`pulse_change_${mainAddr}`, changeAddr); } catch {}
  return changeAddr;
}

/**
 * Fetch unspent outputs for an address. 547 and 548 lepton outputs are not
 * removed here; the explorer list is already unspent, and a confirmed
 * balance of any size can pay a call. Re-exported from utxoFetch.
 */
export { fetchUtxos };

async function fetchOptionalUtxos(address, networkName) {
  if (!address) return [];
  try {
    return await fetchUtxos(address, networkName);
  } catch (err) {
    stageLog('UTXO_FETCH', { address, status: 'error', error: err?.message || 'unknown', optional: true });
    return [];
  }
}

/** P2PKH lookup stays strict. The matching be1q lookup is fail-safe. */
async function fetchForms(forms, networkName) {
  const legacy = await fetchUtxos(forms.p2pkh, networkName);
  const witness = await fetchOptionalUtxos(forms.p2wpkh, networkName);
  return [...legacy, ...witness];
}

function dedupeUtxos(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const id = `${row.txid}:${row.vout}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(row);
  }
  return out;
}

/**
 * Broadcast a signed raw transaction hex via the Smart Composite Explorer (no backend proxy).
 * Includes error classification for mempool rejection handling.
 */
export async function broadcastTx(txHex, networkName = 'elektron') {
  try {
    const txid = await explorerBroadcast(txHex, networkName);
    // Explorer returns raw txid string — normalize
    const cleanTxid = (txid || '').replace(/"/g, '').trim();
    return { success: true, txid: cleanTxid };
  } catch (err) {
    const explained = explainBroadcastError(err.message || 'Broadcast failed');
    if (explained instanceof Error) throw explained;
    throw new Error(explained);
  }
}

/**
 * Fetch raw transaction hex for PSBT input construction via the Smart Composite Explorer.
 */
async function fetchRawTx(txid, networkName = 'elektron') {
  const hex = await explorerGetRawTx(txid, networkName);
  return typeof hex === 'string' ? hex.trim() : String(hex);
}

/**
 * Build, sign, and broadcast a P2FK transaction entirely client-side.
 *
 * targetAddresses MUST already include the sender as the LAST element.
 * All targetAddresses receive 546-sat dust outputs.
 * Change returns to the published signaling address. Pulse decode only reads
 * 547/548 outputs, so a larger change output on that same address is ignored.
 * Existing coins on the derived changeAddress are still fetched and spent.
 *
 * @param {string} wif - The wallet's private key in WIF format
 * @param {string[]} targetAddresses - P2FK addresses (sender is LAST)
 * @param {string} networkName - 'btc-testnet' or 'btc-mainnet'
 * @param {Array<{address: string, value: number}>} extraOutputs - Additional outputs (e.g. BUY payment)
 * @param {number} feeRate - Fee rate in sat/vB (default: 2)
 * @param {number} dustAmount - Dust amount in satoshis (default: 546)
 * @param {string[]} postPaymentDustAddresses - Dust addresses to add AFTER payment outputs (for BUY tx ordering)
 * @param {number} taxInsertIndex - Position in targetAddresses to insert tax output (-1 = after all targets, before extras)
 * @param {Set<string>} excludeUtxoIds - Set of "txid:vout" strings to skip (for sequential burns)
 * @param {Array} syntheticUtxos - Extra UTXOs not yet in API (e.g. change from prev tx). Each: {txid, vout, value, rawTxHex, source}
 */
export async function buildAndBroadcast(wif, targetAddresses, networkName = 'elektron', extraOutputs = [], feeRate = 0, dustAmount = 546, postPaymentDustAddresses = [], taxInsertIndex = -1, excludeUtxoIds = null, syntheticUtxos = null) {
  void networkName;
  const network = getBitcoinjsNetwork();

  // Network-agnostic WIF parsing — works even if WIF is mainnet but target is testnet
  const keyPair = parseWIFForNetwork(wif, network);
  const mainForms = addressesFromPubkey(keyPair.publicKey, network);
  const addressForm = readAddressForm();
  const senderAddress = addressForForm(mainForms, addressForm);

  // Derive deterministic change address (always recoverable from WIF)
  const changeKeyPair = deriveChangeKeyPair(keyPair, network);
  const changeForms = addressesFromPubkey(changeKeyPair.publicKey, network);
  const changeAddress = addressForForm(changeForms, addressForm);

  // Derive royalties address (another potential source of funds)
  const royTag = Buffer.from('p2fk-royalties', 'utf-8');
  const roySeed = Buffer.concat([keyPair.privateKey, royTag]);
  const royPrivKey = Buffer.from(bitcoin.crypto.sha256(roySeed));
  const royKeyPair = ECPair.fromPrivateKey(royPrivKey, { network, compressed: true });
  const royaltyForms = addressesFromPubkey(royKeyPair.publicKey, network);
  const royaltiesAddress = royaltyForms.p2pkh;

  // Fetch UTXOs from the generated P2PKH addresses and their be1q forms.
  // A failed be1q lookup is treated as empty so a legacy-only explorer
  // cannot block a call that the 1... coins can still pay.
  const [mainUtxos, changeUtxos, royaltyUtxos] = await Promise.all([
    fetchForms(mainForms, networkName),
    fetchForms(changeForms, networkName),
    fetchForms(royaltyForms, networkName),
  ]);

  console.log(`[UTXO] main(${senderAddress}): ${mainUtxos.length}, change(${changeAddress}): ${changeUtxos.length}, royalty(${royaltiesAddress}): ${royaltyUtxos.length}`);

  // Tag each UTXO with its source for correct signing. The same key signs
  // the P2PKH and P2WPKH forms.
  let allUtxos = dedupeUtxos([
    ...mainUtxos.map(u => ({ ...u, source: 'main' })),
    ...changeUtxos.map(u => ({ ...u, source: 'change' })),
    ...royaltyUtxos.map(u => ({ ...u, source: 'royalty' })),
  ]);
  const blocked = new Set(excludeUtxoIds || []);
  for (const id of loadSpentOutpoints()) blocked.add(id);
  const spendWatch = [
    senderAddress, mainForms.p2wpkh,
    changeAddress, changeForms.p2wpkh,
    royaltiesAddress, royaltyForms.p2wpkh,
  ].filter(Boolean);
  try {
    const lists = await Promise.all(spendWatch.map((address) => (
      getAddressTxs(address, { timeout: 8000 }).catch(() => [])
    )));
    const pending = pendingSpentIds(lists.flat());
    for (const id of pending) blocked.add(id);
    stageLog('PENDING_SPENDS', { blocked: blocked.size, pending: pending.length });
  } catch (err) {
    stageLog('PENDING_SPENDS', { error: err?.message || 'lookup failed' });
  }
  const beforeSpendFilter = allUtxos.length;
  allUtxos = excludeSpent(allUtxos, blocked);
  // Add synthetic UTXOs (change outputs from previous sequential transactions,
  // or a RING funding output the explorer /utxo list has not indexed yet).
  // Skip an outpoint already present so the same coin is never selected twice.
  if (syntheticUtxos && syntheticUtxos.length > 0) {
    const seen = new Set(allUtxos.map((u) => `${u.txid}:${u.vout}`));
    for (const su of syntheticUtxos) {
      const id = `${su.txid}:${su.vout}`;
      if (blocked.has(id) || seen.has(id)) continue;
      seen.add(id);
      allUtxos.push({ txid: su.txid, vout: su.vout, value: su.value, status: { confirmed: false }, source: su.source || 'change', _rawTxHex: su.rawTxHex });
    }
  }
  if (!allUtxos.length && beforeSpendFilter > 0) {
    throw new Error('A previous call still spends these coins and the change is not spendable yet. Wait a moment and try again.');
  }

  if (!allUtxos.length) {
    throw new Error(`No UTXOs available across main(${senderAddress}), change(${changeAddress}), royalties(${royaltiesAddress}).`);
  }

  const dustTotal = dustAmount * targetAddresses.length;

  // CRITICAL: Handle address conflicts between dust outputs and extra outputs.
  // The P2FK indexer (Root.cs) uses Dictionary.Add(address, value) which THROWS
  // on duplicate keys. Bitcoin allows multiple outputs to the same address, but
  // the indexer doesn't. So we must merge amounts for duplicate addresses.
  //
  // Strategy: If an extra output's address is already a dust target, it means
  // it's both a P2FK data address AND a payment recipient. In this case, the
  // dust output remains as-is (for P2FK indexing), and the extra payment is
  // kept separately (since P2FK indexer only looks at dust-value outputs for decoding).
  // Extra outputs with value > dustAmount will be ignored by the indexer.
  //
  // BUT: If an extra output happens to be exactly dustAmount (546), it would be
  // treated as a P2FK data output and corrupt the decode. So we ensure all extra
  // outputs are > dustAmount.
  const changeOutputAddress = publishedChangeAddress(senderAddress);
  const usedAddresses = new Set([...targetAddresses, changeOutputAddress].filter(Boolean));
  const safeExtraOutputs = [];
  for (const out of extraOutputs) {
    if (usedAddresses.has(out.address)) {
      // Address conflict: this address already receives dust.
      // Add the payment as a separate output ONLY if it's above dust threshold.
      // If it equals dustAmount, bump it to dustAmount + 1 to avoid P2FK indexer
      // treating it as a data output.
      const safeValue = out.value === dustAmount ? dustAmount + 1 : out.value;
      if (safeValue > dustAmount) {
        safeExtraOutputs.push({ address: out.address, value: safeValue });
      }
      // If safeValue <= dustAmount (shouldn't happen after the bump), skip it
    } else {
      // No conflict — ensure value is above dust to avoid P2FK indexer confusion
      const safeValue = out.value === dustAmount ? dustAmount + 1 : out.value;
      safeExtraOutputs.push({ address: out.address, value: safeValue });
    }
  }
  const extraTotal = safeExtraOutputs.reduce((sum, o) => sum + o.value, 0);
  // Post-payment dust: addresses added AFTER payment outputs (for BUY tx ordering)
  const postDustTotal = dustAmount * postPaymentDustAddresses.length;

  // ── Platform tax: 2% of total outputs or 647 sats, whichever is greater ──
  // Skip tax for non-standard dust amounts (e.g., Walkie-Talkie channel frequencies)
  // Skip tax entirely when taxInsertIndex === -1 (burns don't have tax per SUP protocol)
  let taxOutput = null;
  if (dustAmount === 546 && taxInsertIndex !== -1) {
    try {
      const treasury = await getTreasuryAddress(networkName);
      if (treasury && treasury.address && treasury.address !== senderAddress && treasury.address !== changeAddress) {
        const totalBeforeTax = dustTotal + extraTotal + postDustTotal;
        const TAX_MIN = 647; // above walkie-talkie channel range (546-646)
        const taxAmount = Math.max(Math.ceil(totalBeforeTax * treasury.tax_rate), TAX_MIN);
        taxOutput = { address: treasury.address, value: taxAmount };
      }
    } catch { /* tax is best-effort, don't block the transaction */ }
  }
  const taxTotal = taxOutput ? taxOutput.value : 0;

  const totalOutputs = dustTotal + extraTotal + postDustTotal + taxTotal;

  // +1 for change, +1 for tax (if applicable)
  const outputCount = targetAddresses.length + safeExtraOutputs.length + postPaymentDustAddresses.length + (taxOutput ? 1 : 0) + 1;
  const outputVBytes = outputCount * 34 + 10;

  // Use provided feeRate, or fetch auto fee, or fallback to 3 (was 2, bumped for RBF safety)
  let effectiveFeeRate = feeRate;
  if (!effectiveFeeRate || effectiveFeeRate <= 0) {
    try {
      const stored = sessionStorage.getItem('pulse_fee_rate');
      effectiveFeeRate = stored ? Math.max(parseInt(stored, 10), 3) : 3;
    } catch { effectiveFeeRate = 3; }
  }

  // Confirmed coins first, then the largest. Pending spends were already removed.
  allUtxos = orderUtxos(allUtxos);

  // Select minimum UTXOs needed (avoids consolidating long unconfirmed chains)
  const selectedUtxos = [];
  let selectedTotal = 0;
  for (const utxo of allUtxos) {
    selectedUtxos.push(utxo);
    selectedTotal += utxo.value;
    const txSize = selectedUtxos.length * 148 + outputVBytes;
    const fee = Math.max(txSize * effectiveFeeRate, 300);
    if (selectedTotal >= totalOutputs + fee + DUST_AMOUNT) break;
  }

  const estimatedTxSize = selectedUtxos.length * 148 + outputVBytes;
  const estimatedFee = Math.max(estimatedTxSize * effectiveFeeRate, 300);

  if (selectedTotal < totalOutputs + estimatedFee + DUST_AMOUNT) {
    throw new Error(`Insufficient balance: need ~${totalOutputs + estimatedFee + DUST_AMOUNT} sats, have ${selectedTotal} sats. Fund your wallet and try again.`);
  }

  const psbt = new bitcoin.Psbt({ network });

  // Add inputs — need raw TX hex for each UTXO
  // Synthetic UTXOs already carry their rawTxHex; API UTXOs need to be fetched
  const rawTxHexes = await Promise.all(selectedUtxos.map(u => u._rawTxHex ? Promise.resolve(u._rawTxHex) : fetchRawTx(u.txid, networkName)));
  for (let i = 0; i < selectedUtxos.length; i++) {
    psbt.addInput({
      hash: selectedUtxos[i].txid,
      index: selectedUtxos[i].vout,
      nonWitnessUtxo: Buffer.from(rawTxHexes[i], 'hex'),
      sequence: 0xfffffffd, // Enable BIP125 RBF for fee bumping
    });
  }

  // Add P2FK dust outputs — with tax inserted at the correct position per embii:
  // [encoded data] → [keywords] → [TAX 647] → [object/creator/sender] → [change]
  const effectiveTaxIdx = taxInsertIndex >= 0 ? taxInsertIndex : targetAddresses.length;
  for (let i = 0; i < targetAddresses.length; i++) {
    if (i === effectiveTaxIdx && taxOutput) {
      // Insert platform tax at the "sweet spot" — after keywords, before special addresses
      psbt.addOutput({ address: taxOutput.address, value: BigInt(taxOutput.value) });
    }
    psbt.addOutput({ address: targetAddresses[i], value: BigInt(dustAmount) });
  }
  // If taxInsertIndex == targetAddresses.length, insert after all targets
  if (effectiveTaxIdx >= targetAddresses.length && taxOutput) {
    psbt.addOutput({ address: taxOutput.address, value: BigInt(taxOutput.value) });
  }

  // Add extra outputs (e.g. BUY payment to owner, platform fees)
  // Duplicates already filtered above to avoid crashing the P2FK indexer.
  for (const out of safeExtraOutputs) {
    psbt.addOutput({ address: out.address, value: BigInt(out.value) });
  }

  // Add post-payment dust outputs (BUY tx: objectAddress + senderAddress AFTER payments)
  // This ensures objectAddress lands at Output.Count-2 or Count-3 as required by OBJ.cs
  for (const addr of postPaymentDustAddresses) {
    psbt.addOutput({ address: addr, value: BigInt(dustAmount) });
  }

  // Change returns to the published address so a caller can see remaining ELEK.
  // The 547/548 sender dust output stays separate; decode ignores the larger
  // change output. Keep the value off 546/547/548 so it is never read as payload.
  const change = selectedTotal - totalOutputs - estimatedFee;
  if (shouldCreateChangeOutput(change, dustAmount)) {
    psbt.addOutput({ address: changeOutputAddress, value: BigInt(change) });
  }
  // Dust-sized leftovers become extra miner fee.

  // Sign all inputs — use source tag to determine which key pair
  for (let i = 0; i < selectedUtxos.length; i++) {
    const src = selectedUtxos[i].source;
    const signingKey = src === 'change' ? changeKeyPair : src === 'royalty' ? royKeyPair : keyPair;
    psbt.signInput(i, signingKey);
  }

  psbt.finalizeAllInputs();
  const txHex = psbt.extractTransaction().toHex();

  // Broadcast with auto-retry: if mempool rejects due to low fee, rebuild with higher rate
  try {
    const result = await broadcastTx(txHex, networkName);
    // Don't clear fee rate — user's selected rate should persist across transactions
    // Track which UTXOs were consumed for sequential batch operations
    const spentUtxoIds = new Set(selectedUtxos.map(u => `${u.txid}:${u.vout}`));
    rememberSpentOutpoints(spentUtxoIds);
    // Build change output info for chaining sequential transactions
    let changeUtxo = null;
    if (shouldCreateChangeOutput(change, dustAmount)) {
      // Count actual outputs to find change vout
      let changeVout = targetAddresses.length + safeExtraOutputs.length + postPaymentDustAddresses.length + (taxOutput ? 1 : 0);
      changeUtxo = { txid: result.txid, vout: changeVout, value: change, rawTxHex: txHex, source: 'main' };
    }
    return { ...result, addressCount: targetAddresses.length, costSats: totalOutputs, platformFee: taxTotal, spentUtxoIds, changeUtxo };
  } catch (err) {
    if (err.retryable && effectiveFeeRate < 10) {
      // Retry with bumped fee rate (cap at 10 sat/vB — not 20)
      const bumpedRate = Math.min(effectiveFeeRate + 2, 10);
      try { sessionStorage.setItem('pulse_fee_rate', String(bumpedRate)); } catch {}
      return buildAndBroadcast(wif, targetAddresses, networkName, extraOutputs, bumpedRate, dustAmount, postPaymentDustAddresses, taxInsertIndex, excludeUtxoIds, syntheticUtxos);
    }
    // Non-retryable or already at max fee — throw with user-friendly message
    if (err.retryable) {
      throw new Error('A previous transaction is still pending. Wait for it to confirm (~10 min), or try again.');
    }
    throw err;
  }
}
