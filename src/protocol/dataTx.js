/**
 * Self-spend OP_RETURN transaction builder for PLSP and PLSB records.
 *
 * Spends P2WPKH (be1q...) or P2PKH (1...) UTXOs of the published signaling
 * key and returns leftover change to that same published address. Change
 * stays off the 546/547/548 dust markers so these transactions cannot be
 * read as RING or ANSW. This module builds and signs; it does not broadcast.
 */
import { Buffer } from 'buffer';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { getBitcoinjsNetwork } from '../config/chain';
import {
  addressesFromPubkey,
  normalizeAddress,
  parseAddress,
} from '../signaling/addressFormat';
import { publishedChangeAddress, shouldCreateChangeOutput } from '../signaling/txBuilder';
import { encodeOpReturnScripts } from './opReturn';

const ECPair = ECPairFactory(ecc);
bitcoin.initEccLib(ecc);

export const DEFAULT_DATA_FEE_RATE = 3;
export const MIN_DATA_FEE = 300;
const DUST_FLOOR = 546;
const MARKER_VALUES = new Set([546, 547, 548]);

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function parseWif(wif, network) {
  const clean = String(wif || '').split('').filter((c) => BASE58.includes(c)).join('');
  const parsed = ECPair.fromWIF(clean, [network, bitcoin.networks.bitcoin, bitcoin.networks.testnet]);
  return ECPair.fromPrivateKey(parsed.privateKey, { network, compressed: parsed.compressed });
}

function outputVBytes(address) {
  const parsed = parseAddress(address);
  if (parsed?.type === 'p2wpkh') return 31;
  return 34;
}

function inputVBytes(utxo, published) {
  const parsed = parseAddress(utxo?.address || published);
  if (parsed?.type === 'p2wpkh') return 68;
  return 148;
}

export function estimateOpReturnTxSize({ utxos, publishedAddress, scripts, includeChange }) {
  let size = 10;
  for (const utxo of utxos) size += inputVBytes(utxo, publishedAddress);
  for (const script of scripts) size += 9 + script.length;
  if (includeChange) size += outputVBytes(publishedAddress);
  return size;
}

export function estimateOpReturnFee({ utxos, publishedAddress, scripts, feeRate = DEFAULT_DATA_FEE_RATE, includeChange = true }) {
  const rate = Number(feeRate) > 0 ? Number(feeRate) : DEFAULT_DATA_FEE_RATE;
  const vsize = estimateOpReturnTxSize({ utxos, publishedAddress, scripts, includeChange });
  return Math.max(Math.ceil(vsize * rate), MIN_DATA_FEE);
}

function insufficientFunds(need, have) {
  const err = new Error(`Insufficient funds: need ~${need} leptons, have ${have} leptons. Fund the signaling address and try again.`);
  err.code = 'insufficient-funds';
  err.need = need;
  err.have = have;
  return err;
}

function selectUtxos(utxos, scripts, publishedAddress, feeRate) {
  const ordered = [...utxos].sort((a, b) => Number(b.value) - Number(a.value));
  const selected = [];
  let total = 0;
  for (const utxo of ordered) {
    selected.push(utxo);
    total += Number(utxo.value) || 0;
    const fee = estimateOpReturnFee({
      utxos: selected,
      publishedAddress,
      scripts,
      feeRate,
      includeChange: true,
    });
    if (total >= fee + DUST_FLOOR) {
      return { selected, total, fee };
    }
  }
  const fee = estimateOpReturnFee({
    utxos: selected.length ? selected : [{ address: publishedAddress }],
    publishedAddress,
    scripts,
    feeRate,
    includeChange: false,
  });
  throw insufficientFunds(fee + DUST_FLOOR, total);
}

function addInput(psbt, utxo) {
  const raw = utxo.rawTxHex || utxo.nonWitnessUtxoHex;
  if (!raw) throw new Error(`UTXO ${utxo.txid}:${utxo.vout} is missing rawTxHex`);
  psbt.addInput({
    hash: utxo.txid,
    index: utxo.vout,
    nonWitnessUtxo: Buffer.from(String(raw).trim(), 'hex'),
    sequence: 0xfffffffd,
  });
}

/**
 * Build and sign a self-spend OP_RETURN transaction.
 *
 * @returns {{ txHex: string, txid: string, fee: number, change: number, vsize: number }}
 */
export function buildSignedOpReturnTx({
  wif,
  payload,
  utxos,
  publishedAddress = null,
  feeRate = DEFAULT_DATA_FEE_RATE,
}) {
  const network = getBitcoinjsNetwork();
  const keyPair = parseWif(wif, network);
  const forms = addressesFromPubkey(keyPair.publicKey, network);
  const rows = Array.isArray(utxos) ? utxos.filter((u) => u && u.txid && Number.isFinite(Number(u.vout))) : [];
  if (!rows.length) throw insufficientFunds(MIN_DATA_FEE + DUST_FLOOR, 0);

  const firstParsed = parseAddress(rows[0].address || publishedAddress || forms.p2wpkh || forms.p2pkh);
  const published = normalizeAddress(
    publishedAddress
    || (firstParsed?.type === 'p2pkh' ? forms.p2pkh : (forms.p2wpkh || forms.p2pkh)),
  );
  if (!parseAddress(published)) throw new Error('Published signaling address is not valid');

  const scripts = encodeOpReturnScripts(payload);
  const { selected, total } = selectUtxos(rows, scripts, published, feeRate);

  let fee = estimateOpReturnFee({
    utxos: selected,
    publishedAddress: published,
    scripts,
    feeRate,
    includeChange: true,
  });
  let change = total - fee;
  let includeChange = shouldCreateChangeOutput(change, DUST_FLOOR);
  if (!includeChange) {
    fee = total;
    change = 0;
  } else if (MARKER_VALUES.has(change)) {
    includeChange = false;
    fee = total;
    change = 0;
  }

  const psbt = new bitcoin.Psbt({ network });
  for (const utxo of selected) addInput(psbt, utxo);
  for (const script of scripts) {
    psbt.addOutput({ script, value: 0n });
  }
  const changeAddress = publishedChangeAddress(published);
  if (includeChange) {
    psbt.addOutput({ address: changeAddress, value: BigInt(change) });
  }

  for (let i = 0; i < selected.length; i += 1) {
    psbt.signInput(i, keyPair);
  }
  psbt.finalizeAllInputs();
  const tx = psbt.extractTransaction();

  for (const out of tx.outs) {
    const value = Number(out.value);
    if (MARKER_VALUES.has(value)) {
      throw new Error('OP_RETURN transaction created a 546/547/548 output');
    }
  }

  return {
    txHex: tx.toHex(),
    txid: tx.getId(),
    fee,
    change: includeChange ? change : 0,
    vsize: tx.virtualSize(),
    publishedAddress: published,
    inputCount: selected.length,
  };
}

export function buildProfileTx(args) {
  return buildSignedOpReturnTx(args);
}

export function buildBackupTx(args) {
  return buildSignedOpReturnTx(args);
}
