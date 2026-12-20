/**
 * WebRTC P2P Audio/Video Engine — Elektron-mempool-signaled calling.
 *
 * Architecture (unchanged from Cthulhu's phone path):
 *   1. Caller creates WebRTC offer (SDP) → encrypts with ECIES → P2FK transaction to recipient
 *   2. Recipient detects RING in the Elektron mempool → decrypts SDP → creates WebRTC answer
 *   3. Answer encrypted → P2FK transaction back to caller
 *   4. Caller decrypts answer → WebRTC peer connection established → live audio/video
 *
 * Confirmation is not required. Mempool propagation is the signal.
 * Chain endpoints and ICE servers come from src/config.
 */
import * as bitcoin from 'bitcoinjs-lib';
import { Buffer } from 'buffer';
import { eciesDecrypt, unwrapSEC } from '../crypto/ecies';
import { buildAndBroadcast } from './txBuilder';
import { getRawTx } from './chainExplorer';
import {
  attachRingFunding,
  resolveRingFundingUtxos,
  ringFundingExtraOutputs,
} from './ringFunding';
import { iceConfigSummary, iceForCall, syncRelayMode } from '../config/ice';
import { getMempoolApiBase, getMempoolWsUrl, addressTxsUrl } from '../config/chain';
import { requestCallMedia } from '../phone/mediaPermissions';
import { stageLog } from '../phone/callDebugLog';
import { loadSettings, RECENT_CONFIRMED_SIGNAL_SEC } from '../storage/settings';
import { claimHandledTx } from './signalGate';
import { fetchUnseenMempoolTxs } from './mempoolList';
import { fetchHexWithRetry, txFromHex } from './txHex';
import { compressSDP, decompressSDP } from './sdpCompress';
import { limitCallCodecs, preferCallCodecs } from './callCodecs';
import { waitForIceGathering } from './iceGather';
import { capOutboundVideo } from '../phone/videoCap';
import {
  callStamp, judgeCall, payloadHash, persistedSeenCalls, readCallId, splitCallSalt, timestampFromSalt,
} from './callAuth';
import { buildPrivateMessageTransaction, recoverSignedPayload, splitSignedPayload } from './p2fk';
import { addressForms, sameAddressKey } from './addressFormat';
import { getBitcoinjsNetwork } from '../config/chain';

const RING_DUST = 547;   // Dust (leptons) for RING (offer)
const ANSW_DUST = 548;   // Dust (leptons) for ANSWER

/** Txids this page broadcast. Used so a sender does not ring on their own signal. */
const outboundTxids = new Set();

export function rememberOutboundTxid(txid) {
  if (txid) outboundTxids.add(txid);
}

function isOutboundTxid(txid) {
  return outboundTxids.has(txid);
}

/**
 * Create a WebRTC peer connection with optional video.
 * @param {object} options - { video: boolean }
 * @returns {{ pc: RTCPeerConnection, localStream: MediaStream }}
 */
export async function createMediaConnection({ video = false, onWaiting, existingStream = null } = {}) {
  const media = await requestCallMedia({ video, onWaiting, existingStream });
  const search = typeof window === 'undefined' ? '' : window.location.search;
  const storage = typeof window === 'undefined' ? null : window.localStorage;
  syncRelayMode(search, storage);
  const ice = iceForCall();
  stageLog('ICE_MODE', { mode: ice.mode, policy: ice.policy || 'default', ...iceConfigSummary(ice.servers) });
  const pcConfig = { iceServers: ice.servers };
  if (ice.policy) pcConfig.iceTransportPolicy = ice.policy;
  const pc = new RTCPeerConnection(pcConfig);

  for (const track of media.stream.getTracks()) {
    pc.addTrack(track, media.stream);
  }
  await capOutboundVideo(pc);

  return {
    pc,
    localStream: media.stream,
    video: media.video,
    fellBack: !!media.fellBack,
    cameraError: media.cameraError || null,
  };
}

// Keep backward compat alias
export const createAudioConnection = () => createMediaConnection({ video: false });

/**
 * Create a WebRTC offer and wait for ICE gathering to complete.
 * Returns the complete SDP offer with embedded ICE candidates.
 */
export async function createOffer(pc) {
  preferCallCodecs(pc);
  const offer = await pc.createOffer();
  const limited = limitCallCodecs(offer.sdp);
  try {
    await pc.setLocalDescription({ type: 'offer', sdp: limited });
  } catch (err) {
    stageLog('CODEC_LIMIT', { ok: false, where: 'offer', error: err?.message || 'rejected' });
    await pc.setLocalDescription(offer);
  }

  await waitForIceGathering(pc);
  await capOutboundVideo(pc);

  return pc.localDescription.sdp;
}

/**
 * Create a WebRTC answer from a received offer.
 */
export async function createAnswer(pc, offerSDP) {
  await pc.setRemoteDescription(new RTCSessionDescription({
    type: 'offer',
    sdp: offerSDP,
  }));

  preferCallCodecs(pc);
  const answer = await pc.createAnswer();
  const limited = limitCallCodecs(answer.sdp);
  try {
    await pc.setLocalDescription({ type: 'answer', sdp: limited });
  } catch (err) {
    stageLog('CODEC_LIMIT', { ok: false, where: 'answer', error: err?.message || 'rejected' });
    await pc.setLocalDescription(answer);
  }

  await waitForIceGathering(pc);
  await capOutboundVideo(pc);

  return pc.localDescription.sdp;
}

/**
 * Apply a received answer SDP to the peer connection.
 */
export async function applyAnswer(pc, answerSDP) {
  await pc.setRemoteDescription(new RTCSessionDescription({
    type: 'answer',
    sdp: answerSDP,
  }));
}

/**
 * Build and broadcast a RING (call offer) transaction via mempool.
 *
 * Payload format: RING:<callerAddress>|<callerPKX>|<callerPKY>|<compressed_sdp>
 * This embeds the caller's identity so the receiver can:
 * 1. Display the caller's name/avatar (even if tx came from change address)
 * 2. Encrypt the ANSW back using the caller's public keys
 *
 * @param {string} recipientAddress - Recipient's Bitcoin address
 * @param {string} pkx - Recipient's PKX hex
 * @param {string} pky - Recipient's PKY hex
 * @param {string} sdpOffer - The WebRTC SDP offer string
 * @param {string} wif - Caller's WIF private key
 * @param {string} callerAddress - Caller's main Bitcoin address
 * @param {string} callerPKX - Caller's PKX hex
 * @param {string} callerPKY - Caller's PKY hex
 * @param {string} network - Network name (e.g., 'btc-testnet')
 * @param {{ fundRecipientSats?: number }} [options] - Optional gift paid to the
 *   recipient in the same RING tx. Default 0 keeps the historical signature.
 * @returns {Promise<{txid: string, success: boolean}>}
 */
export async function broadcastRing(recipientAddress, pkx, pky, sdpOffer, wif, callerAddress, callerPKX, callerPKY, network, options = {}) {
  const compressed = compressSDP(sdpOffer);
  // Embed caller identity: address|pkx|pky|sdp
  const message = `RING:${callerAddress}|${callerPKX}|${callerPKY}|${compressed}`;

  const txData = await buildPrivateMessageTransaction(wif, message, recipientAddress, pkx, pky, network, {
    salt: callStamp(),
  });

  const extraOutputs = ringFundingExtraOutputs(recipientAddress, options?.fundRecipientSats);

  const result = await buildAndBroadcast(
    wif,
    txData.addresses,
    network,
    extraOutputs,
    0,
    RING_DUST,
    [],
    txData.taxInsertIndex,
  );
  if (result?.txid) rememberOutboundTxid(result.txid);
  return result;
}

/**
 * Build and broadcast an ANSWER transaction.
 */
export async function broadcastAnswer(callerAddress, pkx, pky, sdpAnswer, wif, network, callId, syntheticUtxos = null) {
  const compressed = compressSDP(sdpAnswer);
  const marked = callId ? `${compressed}\na=pulse-call:${callId}` : compressed;
  const message = `ANSW:${marked}`;

  const txData = await buildPrivateMessageTransaction(wif, message, callerAddress, pkx, pky, network, {
    salt: callStamp(),
  });

  const result = await buildAndBroadcast(
    wif,
    txData.addresses,
    network,
    [],
    0,
    ANSW_DUST,
    [],
    txData.taxInsertIndex,
    null,
    syntheticUtxos,
  );
  if (result?.txid) rememberOutboundTxid(result.txid);
  return result;
}

/**
 * Decode a RING or ANSWER from a mempool transaction.
 * Returns { type: 'RING'|'ANSW', sdp, from, txid } or null.
 */
export function decodeCallSignal(tx, myAddress, privateKey) {
  if (!tx?.vout) return null;

  // Check for RING_DUST or ANSW_DUST
  const hasRing = tx.vout.some(out => out.value === RING_DUST);
  const hasAnsw = tx.vout.some(out => out.value === ANSW_DUST);
  if (!hasRing && !hasAnsw) return null;

  const dustValue = hasRing ? RING_DUST : ANSW_DUST;
  const signalType = hasRing ? 'RING' : 'ANSW';

  // Check if this tx is addressed to us
  const dustOutputs = tx.vout.filter(
    out => out.value === dustValue && out.scriptpubkey_address
  );
  const isForMe = dustOutputs.some(o => sameAddressKey(o.scriptpubkey_address, myAddress));
  if (!isForMe) return null;

  // Sender: check transaction inputs first (most reliable), fall back to dust outputs
  const inputAddresses = (tx.vin || [])
    .map(v => v.prevout?.scriptpubkey_address)
    .filter(Boolean);
  // Use first input address as primary sender, but return all for contact matching
  const senderAddr = inputAddresses[0] || dustOutputs[dustOutputs.length - 1]?.scriptpubkey_address;

  // Decode P2FK address payloads to get raw bytes
  const allAddrs = dustOutputs.map(o => o.scriptpubkey_address);
  const allBytes = decodeAddressPayloads(allAddrs);

  // Also check OP_RETURN
  let opReturnData = Buffer.alloc(0);
  for (const out of tx.vout) {
    if (out.value === 0 && out.scriptpubkey) {
      try {
        const script = Buffer.from(out.scriptpubkey, 'hex');
        const chunks = bitcoin.script.decompile(script);
        if (chunks && chunks[0] === bitcoin.opcodes.OP_RETURN && Buffer.isBuffer(chunks[1])) {
          opReturnData = chunks[1];
        }
      } catch { /* skip */ }
    }
  }

  const fullRaw = opReturnData.length > 0
    ? Buffer.concat([opReturnData, allBytes])
    : allBytes;

  // Search for SEC pattern
  const P2FK_SEPS = [0x5C, 0x2F, 0x3A, 0x2A, 0x3F, 0x22, 0x3C, 0x3E, 0x7C];
  let secStart = -1;
  for (let i = 0; i < fullRaw.length - 5; i++) {
    if (fullRaw[i] === 0x53 && fullRaw[i + 1] === 0x45 && fullRaw[i + 2] === 0x43 && P2FK_SEPS.includes(fullRaw[i + 3])) {
      secStart = i;
      break;
    }
  }

  if (secStart < 0) return null;

  // Parse SEC header
  let j = secStart + 4;
  let sizeStr = '';
  while (j < fullRaw.length && fullRaw[j] >= 0x30 && fullRaw[j] <= 0x39) {
    sizeStr += String.fromCharCode(fullRaw[j]);
    j++;
  }
  if (!sizeStr || j >= fullRaw.length || !P2FK_SEPS.includes(fullRaw[j])) return null;
  j++;
  const contentSize = parseInt(sizeStr, 10);
  const secData = fullRaw.slice(secStart, j + contentSize);

  return {
    type: signalType,
    secData: new Uint8Array(secData),
    from: senderAddr,
    inputAddresses, // All input addresses for contact matching
    txid: tx.txid,
    dustValue,
  };
}

/** A mempool-list hit is tagged after decode. The address poll uses its own source. */
export function acceptMempoolListTx(tx, myAddress) {
  const signal = decodeCallSignal(tx, myAddress, null);
  if (!signal) return null;
  return attachRingFunding({ ...signal, source: 'mempool-list' }, tx, myAddress);
}

/**
 * Decrypt a call signal's SDP payload.
 * RING format: "RING:<address>|<pkx>|<pky>|<compressed_sdp>"
 * ANSW format: "ANSW:<compressed_sdp>"
 */
export async function decryptCallSignal(signal, privateKey, context = {}) {
  const { stripSigPrefix } = await import('./p2fk');
  const encrypted = unwrapSEC(signal.secData);
  const decrypted = await eciesDecrypt(privateKey, encrypted);

  const signed = splitSignedPayload(decrypted);
  const messageBytes = signed ? signed.messageBytes : stripSigPrefix(decrypted);
  const signer = signed ? recoverSignedPayload(messageBytes, signed.signature) : null;
  const text = new TextDecoder().decode(messageBytes);

  const colonIdx = text.indexOf(':');
  if (colonIdx < 0) return null;

  const prefix = text.slice(0, colonIdx);
  let payload = text.slice(colonIdx + 1);

  // Strip the salt suffix <<-NNNNN>>
  const saltPattern = /<<-?\d+>>$/;
  payload = payload.replace(saltPattern, '');

  // For RING signals, parse embedded caller identity
  let callerAddress = null, callerPKX = null, callerPKY = null;
  let compressedSDP = payload;

  if (prefix === 'RING') {
    // New format: address|pkx|pky|sdp
    const parts = payload.split('|');
    if (parts.length >= 4) {
      callerAddress = parts[0];
      callerPKX = parts[1];
      callerPKY = parts[2];
      compressedSDP = parts.slice(3).join('|'); // rejoin in case SDP has |
    }
    // Old format (no identity): just compressed SDP — callerAddress stays null
  }

  const salted = splitCallSalt(text);
  const timestampMs = timestampFromSalt(salted.salt);
  const sdp = decompressSDP(compressedSDP);
  const callId = readCallId(sdp);
  // recoverSignedPayload returns the signer's P2PKH address. judgeCall
  // accepts that signer when the claimed or dialed address is the be1q
  // form of the same hash160.
  const decision = judgeCall({
    kind: prefix,
    signaturePresent: !!signed,
    signatureValid: !!signer,
    signerAddress: signer?.address || null,
    claimedAddress: callerAddress,
    claimedPkx: callerPKX,
    claimedPky: callerPKY,
    signerPkx: signer?.pkx || null,
    signerPky: signer?.pky || null,
    timestampMs,
    callId,
    expectedCallId: context.expectedCallId || null,
    dialedAddress: context.dialedAddress || null,
    payloadHash: payloadHash(messageBytes),
    now: context.now || Date.now(),
    seen: context.seen || persistedSeenCalls(),
  });
  if (!decision.ok) {
    const event = prefix === 'ANSW' ? 'ANSW_REJECTED' : 'RING_REJECTED';
    stageLog(event, { txid: signal?.txid || null, reason: decision.reason });
    return { type: prefix, rejected: true, reason: decision.reason, sdp, callerAddress, callerPKX, callerPKY };
  }
  if (decision.legacy) {
    stageLog('LEGACY_UNVERIFIED', { txid: signal?.txid || null, type: prefix, reason: decision.reason });
  }

  return { type: prefix, sdp, callerAddress, callerPKX, callerPKY, callId, legacy: decision.legacy };
}

/**
 * Decode P2FK dust addresses to raw byte payloads.
 * Chunks stay Base58Check. A Bech32 fallback is accepted only for witness
 * version 0 with a 20-byte program, so a 32-byte program cannot inject bytes.
 */
export function decodeAddressPayloads(addresses) {
  const buffers = [];
  const hrp = getBitcoinjsNetwork().bech32;
  for (const addr of addresses) {
    try {
      const decoded = bitcoin.address.fromBase58Check(addr);
      buffers.push(Buffer.from(decoded.hash));
    } catch {
      try {
        const decoded = bitcoin.address.fromBech32(addr);
        if (decoded.prefix === hrp && decoded.version === 0 && decoded.data && decoded.data.length === 20) {
          buffers.push(Buffer.from(decoded.data));
        }
      } catch { /* skip */ }
    }
  }
  return buffers.length > 0 ? Buffer.concat(buffers) : Buffer.alloc(0);
}

/** Quiet polls are one summary line every this many polls. Poll interval is 4s. */
const MONITOR_POLL_LOG_EVERY = 5;
const MEMPOOL_TX_FETCH_CONCURRENCY = 4;
const MEMPOOL_TX_FETCH_CAP = 20;

function outputValueToUs(tx, myAddress) {
  let sum = 0;
  for (const out of tx?.vout || []) {
    if (sameAddressKey(out?.scriptpubkey_address, myAddress)) sum += Number(out.value) || 0;
  }
  return sum;
}

function txInputAddresses(tx) {
  return (tx?.vin || []).map((input) => input?.prevout?.scriptpubkey_address).filter(Boolean);
}

/**
 * True when this page spent the tx or the tx spends our signaling address
 * (or another address we passed in, such as change). The sender dust output
 * still pays 547/548 to our signaling address; that is not a call to us.
 */
function isSelfSentTx(tx, myAddress, ownInputAddresses) {
  if (isOutboundTxid(tx?.txid)) return true;
  const own = [myAddress, ...(ownInputAddresses || [])].filter(Boolean);
  return txInputAddresses(tx).some((addr) => own.some((mine) => sameAddressKey(addr, mine)));
}

function paysUsSignalDust(tx, myAddress) {
  return (tx?.vout || []).some((out) => (
    sameAddressKey(out?.scriptpubkey_address, myAddress)
    && (out.value === RING_DUST || out.value === ANSW_DUST)
  ));
}

/**
 * Age of a watched tx in seconds.
 * Confirmed: now minus block_time. Unconfirmed: now minus first time we saw it.
 */
function watchedTxAgeSec(tx, firstSeenMs) {
  if (tx?.status?.confirmed && Number.isFinite(Number(tx.status.block_time))) {
    return Math.round(Date.now() / 1000 - Number(tx.status.block_time));
  }
  const seen = firstSeenMs.get(tx?.txid);
  if (!seen) return 0;
  return Math.max(0, Math.round((Date.now() - seen) / 1000));
}

/**
 * Classify one tx the explorer says touches our address.
 * Does not decrypt and does not change the payload.
 * A confirmed tx is delivered only when the testing toggle is on and
 * block_time is within RECENT_CONFIRMED_SIGNAL_SEC. Older confirmed txs
 * stay rejected.
 * Returns { fields, signal }.
 */
function classifyWatchedTx(tx, myAddress, firstSeenMs, acceptRecentConfirmed) {
  const confirmed = !!tx?.status?.confirmed;
  const blockTime = Number.isFinite(Number(tx?.status?.block_time))
    ? Number(tx.status.block_time)
    : null;
  const ageSec = watchedTxAgeSec(tx, firstSeenMs);
  const outputValue = outputValueToUs(tx, myAddress);
  const fields = {
    txid: tx.txid,
    confirmed,
    blockTime,
    ageSec,
    outputValue,
    reason: 'wrong amount',
  };

  if (outputValue === 0) {
    fields.reason = 'not to us';
    return { fields, signal: null };
  }
  if (!paysUsSignalDust(tx, myAddress)) {
    return { fields, signal: null };
  }

  const recentEnough = confirmed
    && blockTime != null
    && ageSec <= RECENT_CONFIRMED_SIGNAL_SEC;
  if (confirmed && !(acceptRecentConfirmed && recentEnough)) {
    fields.reason = 'confirmed-filtered';
    return { fields, signal: null };
  }

  const signal = decodeCallSignal(tx, myAddress, null);
  if (!signal) {
    fields.reason = 'decode failed';
    return { fields, signal: null };
  }
  fields.reason = signal.type === 'ANSW' ? 'parsed ANSW' : 'parsed RING';
  fields.source = confirmed ? 'recently-confirmed' : 'mempool';
  return { fields, signal: attachRingFunding(signal, tx, myAddress) };
}

/**
 * Create a mempool monitor specifically for phone call signals.
 * Watches for RING and ANSW transactions addressed to the user.
 *
 * @param {string} myAddress - User's Bitcoin address
 * @param {string} network - Network name
 * @param {function} onSignal - Callback: ({ type, secData, from, txid }) => void
 * @param {{ logActivity?: boolean, ownInputAddresses?: string[] }} [options]
 *   logActivity writes background monitor lines even when no call is on screen.
 *   ownInputAddresses are extra addresses we spend from (the change address).
 *   An input from our signaling address or from that list, or a txid we just
 *   broadcast, is logged as self-sent and not delivered.
 * @returns {{ connect, disconnect }}
 */
export function createCallMonitor(myAddress, network, onSignal, options = {}) {
  void network;
  const logActivity = options.logActivity === true;
  const watcher = logActivity ? 'incoming' : 'answer';
  const ownInputAddresses = options.ownInputAddresses || [];
  const wsUrl = getMempoolWsUrl();
  const seenTxids = new Set();
  const firstSeenMs = new Map();
  const secondNoted = new Set();
  const fetchedMempoolIds = new Set();
  const mempoolInflight = new Set();
  const answerHandled = [];
  let answerBacklogLogged = false;
  let ws = null;
  let alive = false;
  let pollTimer = null;
  let reconnectTimer = null;
  let polls = 0;
  let mempoolPolls = 0;

  const noteAlreadyHandled = (txid, via, firstPath) => {
    if (watcher === 'answer') {
      answerHandled.push(txid);
      return;
    }
    const noteKey = `${txid}:${via}`;
    if (secondNoted.has(noteKey)) return;
    secondNoted.add(noteKey);
    stageLog('MONITOR_TX', {
      txid,
      reason: 'already handled',
      firstPath: firstPath || null,
      secondPath: via,
      watcher,
    });
  };

  const flushAnswerHandled = (via) => {
    if (!answerHandled.length) return;
    const batch = answerHandled.splice(0, answerHandled.length);
    if (batch.length === 1) {
      const noteKey = `${batch[0]}:${via}`;
      if (secondNoted.has(noteKey)) return;
      secondNoted.add(noteKey);
      stageLog('MONITOR_TX', {
        txid: batch[0],
        reason: 'already handled',
        secondPath: via,
        watcher,
      });
      return;
    }
    if (answerBacklogLogged) return;
    answerBacklogLogged = true;
    stageLog('MONITOR_TX', {
      reason: 'already handled',
      count: batch.length,
      via,
      watcher,
    });
  };

  const considerTx = (tx, via, flags = {}) => {
    if (!tx?.txid) return 'ignored';
    if (!firstSeenMs.has(tx.txid)) firstSeenMs.set(tx.txid, Date.now());

    if (!flags.preclaimed) {
      const claim = claimHandledTx(tx.txid, via, watcher);
      if (!claim.claimed) {
        noteAlreadyHandled(tx.txid, via, claim.firstPath);
        return 'already-handled';
      }
    }
    seenTxids.add(tx.txid);

    const logFetch = logActivity || via === 'mempool-list';
    if (isSelfSentTx(tx, myAddress, ownInputAddresses)) {
      if (logFetch) {
        const blockTime = Number.isFinite(Number(tx?.status?.block_time))
          ? Number(tx.status.block_time)
          : null;
        stageLog('MONITOR_TX', {
          txid: tx.txid,
          confirmed: !!tx?.status?.confirmed,
          blockTime,
          ageSec: watchedTxAgeSec(tx, firstSeenMs),
          outputValue: outputValueToUs(tx, myAddress),
          reason: 'self-sent',
          via,
        });
      }
      return 'new';
    }

    const acceptRecentConfirmed = loadSettings().accept_recent_confirmed === true;
    const classified = classifyWatchedTx(
      tx, myAddress, firstSeenMs, acceptRecentConfirmed,
    );
    const { signal } = classified;
    const fields = classified.fields;
    if (signal && via === 'mempool-list') fields.source = 'mempool-list';
    if (logFetch) stageLog('MONITOR_TX', { ...fields, via });
    if (signal) {
      const relevant = (watcher === 'incoming' && signal.type === 'RING')
        || (watcher === 'answer' && signal.type === 'ANSW');
      if (relevant) {
        stageLog('MONITOR_ACCEPT', {
          txid: fields.txid,
          type: signal.type,
          ageSec: fields.ageSec,
          source: fields.source,
          watcher,
        });
      }
      onSignal(signal);
    }
    return 'new';
  };

  const connectWs = () => {
    if (!alive || !wsUrl) return;
    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        for (const watched of addressForms(myAddress)) {
          ws.send(JSON.stringify({ 'track-address': watched }));
        }
      };
      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data);
          if (data['address-transactions']) {
            for (const tx of (data['address-transactions'].mempool || [])) {
              considerTx(tx, 'ws');
            }
          }
        } catch { /* ignore parse errors */ }
      };
      ws.onclose = () => {
        if (alive) reconnectTimer = setTimeout(connectWs, 3000);
      };
      ws.onerror = () => { ws?.close(); };
    } catch { /* WebSocket not available */ }
  };

  const poll = async () => {
    if (!alive) return;
    const watched = addressForms(myAddress);
    const endpoint = addressTxsUrl(watched[0] || myAddress);
    let http = 0;
    let txCount = 0;
    let newTxids = 0;
    let alreadySeen = 0;
    let error = null;
    try {
      const seenIds = new Set();
      const txs = [];
      for (let i = 0; i < watched.length; i += 1) {
        const url = addressTxsUrl(watched[i]);
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
          if (i === 0) http = res.status;
          if (!res.ok) {
            if (i === 0) error = `HTTP ${res.status}`;
            continue;
          }
          const body = await res.json();
          if (!Array.isArray(body)) {
            if (i === 0) error = 'response was not a tx list';
            continue;
          }
          for (const tx of body) {
            if (!tx?.txid || seenIds.has(tx.txid)) continue;
            seenIds.add(tx.txid);
            txs.push(tx);
          }
        } catch (e) {
          // The be1q form is optional. A failed companion lookup must not
          // hide transactions already returned for the generated address.
          if (i === 0) throw e;
        }
      }
      txCount = txs.length;
      for (const tx of txs) {
        const kind = considerTx(tx, 'address-poll');
        if (kind === 'new') newTxids += 1;
        else if (kind === 'already-handled') alreadySeen += 1;
      }
    } catch (e) {
      error = e?.message || 'fetch failed';
    }

    polls += 1;
    if (logActivity) {
      const interesting = http !== 200 || newTxids > 0 || !!error;
      const heartbeat = polls === 1 || polls % MONITOR_POLL_LOG_EVERY === 0;
      if (interesting || heartbeat) {
        const line = {
          endpoint,
          http,
          txCount,
          newTxids,
          alreadySeen,
          polls,
        };
        if (error) line.error = error;
        stageLog('MONITOR_POLL', line);
      }
    }
    flushAnswerHandled('address-poll');
    try {
      await pollMempoolList();
    } catch (e) {
      if (logActivity) {
        stageLog('MONITOR_MEMPOOL', {
          endpoint: `${getMempoolApiBase()}/mempool/txids`,
          http: 0,
          error: e?.message || 'fetch failed',
          mempoolSize: 0,
          newTxids: 0,
          fetched: 0,
        });
      }
    }
  };

  const pollMempoolList = async () => {
    if (!alive) return;
    const base = getMempoolApiBase();
    const endpoint = `${base}/mempool/txids`;
    let http = 0;
    let error = null;
    let ids = [];
    let newTxids = 0;
    let fetched = 0;
    try {
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
      http = res.status;
      if (!res.ok) error = `HTTP ${res.status}`;
      else {
        const body = await res.json();
        if (!Array.isArray(body)) error = 'not a list';
        else ids = body.filter((id) => typeof id === 'string' && id);
      }
    } catch (e) {
      error = e?.message || 'fetch failed';
    }

    if (!error) {
      const batch = await fetchUnseenMempoolTxs({
        ids,
        fetched: fetchedMempoolIds,
        inflight: mempoolInflight,
        concurrency: MEMPOOL_TX_FETCH_CONCURRENCY,
        cap: MEMPOOL_TX_FETCH_CAP,
        fetchTx: (txid) => fetchHexWithRetry(async () => {
          try {
            const res = await fetch(`${base}/tx/${txid}/hex`, { signal: AbortSignal.timeout(8000) });
            if (!res.ok) {
              const detail = await res.text().catch(() => '');
              return { ok: false, status: res.status, error: detail.slice(0, 120) || `HTTP ${res.status}` };
            }
            const hex = (await res.text()).trim();
            if (!hex) return { ok: false, status: res.status, error: 'empty hex' };
            const tx = txFromHex(hex, txid);
            if (!tx?.txid) return { ok: false, status: res.status, error: 'hex did not decode' };
            tx.hex = hex;
            return { ok: true, status: res.status, tx };
          } catch (e) {
            return { ok: false, status: 0, error: e?.message || 'fetch failed' };
          }
        }),
      });
      newTxids = batch.newTxids;
      fetched = batch.fetched;
      for (const tx of batch.txs) {
        if (!alive) break;
        considerTx(tx, 'mempool-list');
      }
      if (logActivity) {
        for (const fail of batch.errors) {
          stageLog('MONITOR_TX', {
            txid: fail.txid,
            reason: 'fetch failed',
            status: fail.status,
            error: fail.error,
            via: 'mempool-list',
            watcher,
          });
        }
      }
    }

    mempoolPolls += 1;
    flushAnswerHandled('mempool-list');
    const interesting = http !== 200 || !!error || newTxids > 0 || fetched > 0;
    const heartbeat = mempoolPolls === 1 || mempoolPolls % MONITOR_POLL_LOG_EVERY === 0;
    if (!logActivity) return;
    if (!interesting && !heartbeat) return;
    const line = {
      endpoint,
      http,
      mempoolSize: ids.length,
      newTxids,
      fetched,
      polls: mempoolPolls,
    };
    if (error) line.error = error;
    stageLog('MONITOR_MEMPOOL', line);
  };

  const connect = () => {
    alive = true;
    if (logActivity) {
      stageLog('MONITOR_START', { address: myAddress, endpoint: addressTxsUrl(myAddress) });
    }
    connectWs();
    poll();
    pollTimer = setInterval(poll, 4000);
  };

  const disconnect = () => {
    alive = false;
    clearTimeout(reconnectTimer);
    clearInterval(pollTimer);
    if (ws) { ws.close(); ws = null; }
    if (logActivity) stageLog('MONITOR_STOP', { address: myAddress });
  };

  return { connect, disconnect };
}

/**
 * Check if an SDP contains a video track.
 */
export function sdpHasVideo(sdp) {
  return /m=video\s/.test(sdp || '');
}

/** Synthetic UTXOs from a funded RING, fetching hex when the poll had none. */
export async function ringFundingUtxosForAnswer(signal, myAddress) {
  return resolveRingFundingUtxos(signal, myAddress, { getRawTx });
}

/**
 * Close a peer connection and leave local tracks running.
 * Used when glare yields an outbound attempt and the answer reuses media.
 */
export function closePeerConnection(pc) {
  if (!pc) return;
  try {
    pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null;
    pc.ontrack = null;
  } catch { /* already closed */ }
  try { pc.close(); } catch { /* already closed */ }
}

/**
 * Clean up a peer connection and all associated resources.
 * Stopping tracks and closing the peer connection is the hangup signal the
 * remote side can observe. There is no separate bye message on the wire.
 */
export function cleanupCall(pc, localStream) {
  if (localStream) {
    localStream.getTracks().forEach(t => t.stop());
  }
  closePeerConnection(pc);
}
