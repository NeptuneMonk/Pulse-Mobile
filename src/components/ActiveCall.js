/**
 * ActiveCall — Inline WebRTC P2P call component (audio + video).
 * Renders inside the Viewscreen area, not as a modal overlay.
 * Supports video calls with local/remote video streams, fullscreen,
 * and camera/mic toggles. Falls back gracefully to audio-only.
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  FiPhoneOff, FiMic, FiMicOff, FiVideo, FiVideoOff,
  FiMaximize, FiMinimize, FiWifi, FiAlertTriangle,
} from 'react-icons/fi';
import {
  createMediaConnection,
  createOffer,
  createAnswer,
  applyAnswer,
  broadcastRing,
  broadcastAnswer,
  createCallMonitor,
  decryptCallSignal,
  cleanupCall,
  sdpHasVideo,
} from '../signaling/webrtcPhone';
import { callLog, stageLog } from '../phone/callDebugLog';
import {
  addressKind, candidateLineReport, parseCandidateFields, redactAddress, redactIceText, sdpSections, summarizeIceReport, summarizeSdp,
} from '../signaling/sdpIce';
import { sdpTrimReport } from '../signaling/sdpCompress';
import { countCodecs } from '../signaling/callCodecs';
import { permissionMessage } from '../phone/mediaPermissions';
import { getChangeAddress } from '../signaling/txBuilder';
import { loadSettings, RECENT_CONFIRMED_SIGNAL_SEC } from '../storage/settings';
import { claimHandledTx } from '../signaling/signalGate';
import { fullscreenSupported, isFullscreen as fullscreenActive, enterFullscreen, exitFullscreen } from '../phone/fullscreen';
import {
  startDialingTone, stopDialingTone,
  playConnectedTone, playHangupTone,
  stopAllTones,
} from '../phone/callTones';

/**
 * Stage 2 testing only. Elektron block gaps over the last 600 blocks were
 * mean 68s, median 47s, p90 158s, p99 293s, max 456s. 300s covers p90 and
 * almost p99. The 150s recent-confirmed window is how long AFTER block_time
 * we still accept a signal, not the gap between blocks, so it stays 150.
 */
const CALLER_NO_ANSWER_MS = 300000;
const CONNECTION_TIMEOUT_MS = 90000;
const ICE_STUCK_MS = 20000;
const ICE_STUCK_MESSAGE = 'Still trying to connect. No working path between these networks yet. Hang up and try again.';

function armIceWatch({ pc, startedAt, timers, isHungUp, isCurrent, setIceNote }) {
  const id = setTimeout(() => {
    if (isHungUp() || !isCurrent(pc)) return;
    const ice = pc.iceConnectionState;
    const connection = pc.connectionState;
    if (connection === 'connected' || ice === 'connected' || ice === 'completed') return;
    const trying = ice === 'checking' || ice === 'connecting' || connection === 'connecting' || connection === 'new';
    if (!trying) return;
    stageLog('ICE_STUCK', { ice, connection, elapsedMs: Date.now() - startedAt, afterMs: ICE_STUCK_MS });
    logIcePairs(pc, 'stuck');
    setIceNote(ICE_STUCK_MESSAGE);
  }, ICE_STUCK_MS);
  timers.push(id);
}

function iceFailureMessage(relay) {
  return relay ? "Couldn't connect." : "Couldn't connect (no relay available).";
}

function attachIceLog(pc, startedAt, onRelay) {
  const seen = {};
  pc.addEventListener('icecandidateerror', (event) => {
    stageLog('ICE_CANDIDATE_ERROR', {
      errorCode: event.errorCode ?? null,
      errorText: event.errorText || '',
      url: event.url || '',
      port: event.port ?? null,
      elapsedMs: Date.now() - startedAt,
    });
  });
  pc.addEventListener('icecandidate', (event) => {
    if (!event.candidate) {
      const relay = seen.relay || 0;
      stageLog('ICE_GATHERING_COMPLETE', { counts: seen, elapsedMs: Date.now() - startedAt });
      stageLog('TURN_RESULT', {
        result: relay > 0 ? 'ok' : 'none',
        relay,
        counts: seen,
        elapsedMs: Date.now() - startedAt,
      });
      return;
    }
    const typ = event.candidate.type || 'other';
    seen[typ] = (seen[typ] || 0) + 1;
    if (typ === 'relay' && onRelay) onRelay();
    if (seen[typ] === 1) {
      stageLog('ICE_CANDIDATE_TYPE', { typ, elapsedMs: Date.now() - startedAt });
    }
  });
}

function logSdpIce(role, sdp) {
  stageLog('ICE_SDP', { role, ...summarizeSdp(sdp) });
}

function logRemoteSections(pc, role) {
  const sdp = pc?.remoteDescription?.sdp || '';
  const sections = sdpSections(sdp).map((section) => ({
    name: section.name,
    order: section.order.map((item) => (item.startsWith('a=candidate:') ? 'a=candidate' : item)),
    candidateCount: section.candidateCount,
    endOfCandidates: section.endOfCandidates,
    candidatesInsideMedia: section.candidatesInsideMedia,
  }));
  stageLog('ICE_REMOTE_SDP', { role, sections });
}

async function logSelectedPair(pc) {
  try {
    const stats = await pc.getStats();
    let selectedId = null;
    const locals = new Map();
    const remotes = new Map();
    const pairs = new Map();
    stats.forEach((stat) => {
      if (stat.type === 'transport' && stat.selectedCandidatePairId) selectedId = stat.selectedCandidatePairId;
      else if (stat.type === 'local-candidate') locals.set(stat.id, stat);
      else if (stat.type === 'remote-candidate') remotes.set(stat.id, stat);
      else if (stat.type === 'candidate-pair') pairs.set(stat.id, stat);
    });
    const pair = selectedId ? pairs.get(selectedId) : null;
    const local = pair ? locals.get(pair.localCandidateId) : null;
    const remote = pair ? remotes.get(pair.remoteCandidateId) : null;
    stageLog('ICE_SELECTED_PAIR', {
      localType: local?.candidateType || null,
      remoteType: remote?.candidateType || null,
      protocol: (local?.protocol || remote?.protocol || '').toLowerCase() || null,
      state: pair?.state || null,
    });
  } catch (e) {
    stageLog('ICE_SELECTED_PAIR', { error: redactIceText(e?.message || 'getStats failed') });
  }
}

async function logIcePairs(pc, why) {
  try {
    const stats = await pc.getStats();
    stageLog('ICE_PAIRS', { why, ...summarizeIceReport(stats) });
  } catch (e) {
    stageLog('ICE_PAIRS', { why, error: redactIceText(e?.message || 'getStats failed') });
  }
}

function logCandidateDiff(sdp) {
  stageLog('ICE_SDP_CANDIDATE_LINES', candidateLineReport(sdp));
}

async function logAddRemoteCandidates(pc, sdp) {
  const lines = String(sdp || '').split(/\r?\n/);
  let section = -1;
  let mid = '0';
  for (const line of lines) {
    if (line.startsWith('m=')) {
      section += 1;
      mid = '0';
    } else if (line.startsWith('a=mid:')) {
      mid = line.slice('a=mid:'.length).trim() || mid;
    } else if (line.startsWith('a=candidate:')) {
      const fields = parseCandidateFields(line);
      const row = {
        typ: fields.typ || 'unknown',
        protocol: fields.transport || '',
        kind: addressKind(fields.ip),
        addr: redactAddress(fields.ip),
      };
      try {
        await pc.addIceCandidate({
          candidate: line.slice(2),
          sdpMid: mid,
          sdpMLineIndex: Math.max(section, 0),
        });
        stageLog('ICE_ADD_CANDIDATE', { ...row, ok: true });
      } catch (e) {
        stageLog('ICE_ADD_CANDIDATE', { ...row, ok: false, error: redactIceText(e?.message || 'addIceCandidate failed') });
      }
    }
  }
}

function resolveImageUrl(ref) {
  if (!ref) return null;
  if (ref.startsWith('http')) return ref;
  const upper = (ref || '').toUpperCase();
  if (upper.startsWith('IPFS:')) {
    const path = ref.slice(5).replace(/\\/g, '/');
    const parts = path.split('/');
    return `https://ipfs.io/ipfs/${parts[0]}${parts.length > 1 ? '/' + encodeURIComponent(parts.slice(1).join('/')) : ''}`;
  }
  if (/^Qm[a-zA-Z0-9]{44}/.test(ref) || /^bafy/.test(ref)) return `https://ipfs.io/ipfs/${ref}`;
  return null;
}

export default function ActiveCall({
  contact,
  wif,
  userAddress,
  userPKX,
  userPKY,
  network,
  privateKeyBytes,
  onEnd,
  isIncoming,
  incomingSignal,
  callType = 'audio', // 'audio' or 'video'
  answeringMachine = null, // { greetingUrl, maxSeconds, onRecorded } — auto-record after connect
}) {
  const [callState, setCallState] = useState(isIncoming ? 'answering' : 'initiating');
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [duration, setDuration] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hasVideo, setHasVideo] = useState(callType === 'video');
  const [permError, setPermError] = useState(null);
  const [mediaNote, setMediaNote] = useState('');
  const [iceNote, setIceNote] = useState('');

  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const monitorRef = useRef(null);
  const timerRef = useRef(null);
  const analyserRef = useRef(null);
  const animFrameRef = useRef(null);
  const hungUpRef = useRef(false);
  const wasConnectedRef = useRef(false);
  const connectingRef = useRef(false);
  const relaySeenRef = useRef(false);
  const iceFailedRef = useRef(false);
  const reportedWaitRef = useRef('');
  const startedRef = useRef(false);
  const containerRef = useRef(null);
  const answerAppliedRef = useRef(false);
  const callTimersRef = useRef([]);
  const noAnswerTimerRef = useRef(null);
  const [connectionRoute, setConnectionRoute] = useState('');
  const amStartedRef = useRef(false);
  const hangUpRef = useRef(() => {});
  const audioCtxRef = useRef(null);

  // Audible tone management based on call state
  useEffect(() => {
    if (callState === 'waiting' || callState === 'broadcasting') {
      startDialingTone();
    } else {
      stopDialingTone();
    }
    if (callState === 'connected') {
      playConnectedTone();
    }
    if (callState === 'ended') {
      stopAllTones();
      playHangupTone();
    }
    return () => stopAllTones();
  }, [callState]);

  const finishIceFailure = (pc, startedAt) => {
    if (hungUpRef.current || iceFailedRef.current || !connectingRef.current) return;
    const ice = pc.iceConnectionState;
    const connection = pc.connectionState;
    if (ice !== 'failed' && connection !== 'failed') return;
    iceFailedRef.current = true;
    const relay = relaySeenRef.current;
    stageLog('ICE_FAILED', {
      ice,
      connection,
      relay,
      elapsedMs: startedAt ? Date.now() - startedAt : null,
    });
    logIcePairs(pc, 'ice-failed');
    setIceNote(iceFailureMessage(relay));
    hangUpRef.current('ice-failed');
  };

  // Connection state — direct WebRTC only. Mesh relay was removed.
  useEffect(() => {
    const check = () => {
      const pc = pcRef.current;
      if (!pc || hungUpRef.current) return;
      const state = pc.connectionState;
      if (state === 'connected') {
        wasConnectedRef.current = true;
        reportedWaitRef.current = '';
        setIceNote('');
        setCallState(prev => {
          if (prev !== 'connected') {
            callLog('ICE', 'P2P DIRECT LINK ESTABLISHED');
            setConnectionRoute('direct');
          }
          return 'connected';
        });
      } else if (state === 'failed' && connectingRef.current) {
        finishIceFailure(pc);
      } else if (state === 'failed' && wasConnectedRef.current) {
        callLog('ICE', 'DIRECT LINK FAILED');
        hangUpRef.current('ice-failed');
      } else if (state === 'failed' || state === 'disconnected') {
        // Before the answer is applied, a peer can report failed while the
        // signal is still in the mempool. That wait stays. After connecting
        // starts, a failed connection ends above.
        if (reportedWaitRef.current !== state) {
          reportedWaitRef.current = state;
          stageLog('ICE_WAITING', {
            connection: state,
            ice: pc.iceConnectionState,
            reason: connectingRef.current ? 'connecting' : 'answer not applied yet',
          });
        }
      }
    };
    const interval = setInterval(check, 1000);
    return () => clearInterval(interval);
  }, []);

  // Duration timer
  useEffect(() => {
    if (callState === 'connected') {
      timerRef.current = setInterval(() => setDuration(d => d + 1), 1000);
    }
    return () => clearInterval(timerRef.current);
  }, [callState]);

  // Answering machine: once the WebRTC session is up, play the local greeting
  // into the outbound audio track, then record the remote party.
  useEffect(() => {
    if (!answeringMachine || callState !== 'connected' || amStartedRef.current) return;
    amStartedRef.current = true;
    let recorder = null;
    let timer = null;
    let cancelled = false;

    const run = async () => {
      const pc = pcRef.current;
      if (!pc || hungUpRef.current) return;
      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const dest = ctx.createMediaStreamDestination();
        if (answeringMachine.greetingUrl) {
          const audio = new Audio(answeringMachine.greetingUrl);
          const source = ctx.createMediaElementSource(audio);
          source.connect(dest);
          await audio.play();
          await new Promise((resolve) => {
            audio.onended = resolve;
            audio.onerror = resolve;
          });
        } else {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = 1000;
          gain.gain.value = 0.08;
          osc.connect(gain);
          gain.connect(dest);
          osc.start();
          await new Promise((r) => setTimeout(r, 400));
          osc.stop();
        }
        if (cancelled || hungUpRef.current) return;
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
        const outTrack = dest.stream.getAudioTracks()[0];
        if (sender && outTrack) await sender.replaceTrack(outTrack);
      } catch (e) {
        callLog('WARN', `ANSWERING MACHINE GREETING FAILED: ${e.message}`);
      }
      if (cancelled || hungUpRef.current) return;
      const remoteStream = remoteAudioRef.current?.srcObject;
      if (!remoteStream) {
        callLog('WARN', 'ANSWERING MACHINE: NO REMOTE AUDIO');
        return;
      }
      const mimeType = (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus'))
        ? 'audio/webm;codecs=opus' : 'audio/webm';
      const chunks = [];
      try {
        recorder = new MediaRecorder(remoteStream, { mimeType });
      } catch (e) {
        callLog('ERROR', `ANSWERING MACHINE RECORDER FAILED: ${e.message}`);
        return;
      }
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mimeType });
        answeringMachine.onRecorded?.(blob);
      };
      recorder.start(200);
      callLog('INFO', 'ANSWERING MACHINE RECORDING');
      const maxMs = (answeringMachine.maxSeconds || 15) * 1000;
      timer = setTimeout(() => {
        if (recorder && recorder.state === 'recording') recorder.stop();
        hangUpRef.current('answering-machine');
      }, maxMs);
    };
    run();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [callState, answeringMachine]);

  // Audio level monitoring
  const startAudioLevel = useCallback((stream) => {
    try {
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = { ctx, analyser };
      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(dataArray);
        const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
        setAudioLevel(Math.min(100, avg * 2));
        animFrameRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch { /* AudioContext not available */ }
  }, []);

  // Setup remote stream (audio + video)
  const setupRemoteStream = useCallback((pc) => {
    pc.ontrack = (event) => {
      const stream = event.streams[0];
      if (!stream) return;
      callLog('INFO', `REMOTE TRACK: kind=${event.track.kind}`);

      if (event.track.kind === 'video') {
        setHasVideo(true);
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream;
          remoteVideoRef.current.play().catch(() => {});
          callLog('INFO', 'REMOTE VIDEO STREAM ATTACHED');
        }
      }
      if (event.track.kind === 'audio') {
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = stream;
          remoteAudioRef.current.play().catch(() => {});
          callLog('INFO', 'REMOTE AUDIO STREAM ATTACHED');
        }
        startAudioLevel(stream);
      }
    };
  }, [startAudioLevel]);

  // Attach local video preview
  const attachLocalVideo = useCallback((stream) => {
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack && localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.play().catch(() => {});
    }
  }, []);

  // ── OUTGOING CALL ────────────────────────────────────────────────
  const initiateOutgoingCall = useCallback(async () => {
    const target = contact.urn || contact.address?.slice(0, 12);
    const isVideo = callType === 'video';
    const startedAt = Date.now();
    callLog('INFO', '═══════════════════════════════════════');
    callLog('INFO', `OUTGOING ${isVideo ? 'VIDEO' : 'AUDIO'} CALL TO @${target}`, { address: contact.address, network });
    stageLog('CALL_START', { direction: 'outgoing', video: isVideo, peer: contact.address });

    try {
      setPermError(null);
      setMediaNote('');
      setCallState('permission');
      answerAppliedRef.current = false;
      callLog('INFO', 'WAITING FOR PERMISSION BEFORE RING');
      let pc;
      let localStream;
      try {
        const conn = await createMediaConnection({
          video: isVideo,
          onWaiting: () => setCallState('permission'),
        });
        pc = conn.pc;
        localStream = conn.localStream;
        setHasVideo(!!conn.video);
        if (conn.fellBack) {
          setMediaNote('Camera was not available. This call continues as audio only. No video was signaled.');
          callLog('WARN', `CAMERA ${conn.cameraError?.code || 'UNAVAILABLE'} — AUDIO ONLY, RING NOT YET SENT`);
        }
      } catch (err) {
        setPermError(err?.code ? err : { code: 'failed', kind: 'mic', message: err.message });
        setCallState('permission');
        callLog('ERROR', `MEDIA NOT STARTED: ${err.code || ''} ${err.message}`);
        stageLog('MEDIA_PERMISSION', { ok: false, code: err.code || 'failed', kind: err.kind || 'mic' });
        return;
      }
      pcRef.current = pc;
      localStreamRef.current = localStream;
      setupRemoteStream(pc);
      if (localStream.getVideoTracks().length) attachLocalVideo(localStream);
      callLog('INFO', `MEDIA ACQUIRED — audio:${localStream.getAudioTracks().length} video:${localStream.getVideoTracks().length}`);
      attachIceLog(pc, startedAt, () => { relaySeenRef.current = true; });

      callLog('SDP', 'CREATING SDP OFFER...');
      const offerSDP = await createOffer(pc);
      callLog('SDP', `OFFER READY — ${offerSDP.length} bytes`);
      stageLog('RING_CREATED', {
        bytes: offerSDP.length,
        candidates: (offerSDP.match(/a=candidate/g) || []).length,
        relay: offerSDP.includes(' typ relay') || offerSDP.includes('relay'),
        ...sdpTrimReport(offerSDP),
        codecs: countCodecs(offerSDP),
        elapsedMs: Date.now() - startedAt,
      });
      logSdpIce('local-offer', offerSDP);
      logCandidateDiff(offerSDP);

      // Log ICE candidates for debugging
      const candidateCount = (offerSDP.match(/a=candidate/g) || []).length;
      const hasRelay = offerSDP.includes('relay');
      callLog('ICE', `OFFER HAS ${candidateCount} CANDIDATES (relay: ${hasRelay})`);

      setCallState('broadcasting');
      callLog('TX', 'ENCRYPTING AND BROADCASTING RING VIA ELEKTRON MEMPOOL...');
      let ringResult;
      try {
        ringResult = await broadcastRing(
          contact.address, contact.pkx, contact.pky,
          offerSDP, wif, userAddress, userPKX, userPKY, network
        );
      } catch (broadcastError) {
        stageLog('RING_BROADCAST', { ok: false, error: broadcastError.message, elapsedMs: Date.now() - startedAt });
        throw broadcastError;
      }
      callLog('TX', 'RING BROADCAST SUCCESS', { txid: ringResult?.txid });
      stageLog('RING_BROADCAST', { ok: true, txid: ringResult?.txid || null, elapsedMs: Date.now() - startedAt });
      const ringTxid = ringResult?.txid || null;

      if (hungUpRef.current) return;
      setCallState('waiting');

      // ── ANSWER MONITORING ───────────────────────────────────────
      callLog('INFO', 'MONITORING FOR ANSWER VIA ELEKTRON MEMPOOL...');
      stageLog('ANSW_WATCH', {
        acceptRecentConfirmed: loadSettings().accept_recent_confirmed === true,
        windowSec: RECENT_CONFIRMED_SIGNAL_SEC,
      });
      const monitor = createCallMonitor(userAddress, network, async (signal) => {
        const signalAddrs = [signal.from, ...(signal.inputAddresses || [])];
        if (signalAddrs.includes(userAddress)) return;
        if (signal.type === 'ANSW') {
          if (hungUpRef.current) {
            stageLog('MONITOR_TX', { txid: signal.txid, type: 'ANSW', reason: 'stale' });
            callLog('WARN', 'stale ANSW ignored');
            return;
          }
          if (answerAppliedRef.current) {
            stageLog('MONITOR_TX', { txid: signal.txid, type: 'ANSW', reason: 'answer already applied' });
            callLog('WARN', 'answer already applied');
            return;
          }
          answerAppliedRef.current = true;
          let appliedRemote = false;
          try {
            callLog('RX', 'ANSW DETECTED IN MEMPOOL — DECRYPTING...');
            stageLog('ANSW_OBSERVED', { txid: signal.txid, from: signal.from, elapsedMs: Date.now() - startedAt });
            const decrypted = await decryptCallSignal(signal, privateKeyBytes, {
              dialedAddress: contact.address,
              expectedCallId: ringTxid,
            });
            if (decrypted?.rejected) {
              answerAppliedRef.current = false;
              return;
            }
            if (decrypted?.type === 'ANSW') {
              callLog('SDP', `ANSW DECRYPTED — ${decrypted.sdp.length} bytes`);
              stageLog('ANSW_DECRYPTED', { bytes: decrypted.sdp.length, elapsedMs: Date.now() - startedAt });
              logSdpIce('remote-answer', decrypted.sdp);
              stageLog('MONITOR_DECRYPT', { txid: signal.txid, type: 'ANSW', ok: true });
              if (hungUpRef.current) {
                stageLog('MONITOR_TX', { txid: signal.txid, type: 'ANSW', reason: 'stale' });
                callLog('WARN', 'stale ANSW ignored');
                return;
              }
              appliedRemote = true;
              await applyAnswer(pc, decrypted.sdp);
              if (hungUpRef.current) return;
              if (noAnswerTimerRef.current) {
                clearTimeout(noAnswerTimerRef.current);
                noAnswerTimerRef.current = null;
                stageLog('CALL_TIMEOUT', { cleared: true, reason: 'answer-accepted', elapsedMs: Date.now() - startedAt });
              }
              const connectedPc = pc;
              callTimersRef.current.push(setTimeout(() => {
                if (hungUpRef.current || pcRef.current !== connectedPc || connectedPc.connectionState === 'connected') return;
                callLog('WARN', 'CONNECTION TIMEOUT 90s');
                stageLog('CALL_TIMEOUT', { elapsedMs: Date.now() - startedAt, reason: 'connection-timeout' });
                hangUp('connection-timeout');
              }, CONNECTION_TIMEOUT_MS));
              logRemoteSections(pc, 'remote-answer');
              await logIcePairs(pc, 'after-set-remote');
              await logAddRemoteCandidates(pc, decrypted.sdp);
              await logIcePairs(pc, 'after-add-candidate');
              setCallState('connecting');
              connectingRef.current = true;
              armIceWatch({
                pc,
                startedAt,
                timers: callTimersRef.current,
                isHungUp: () => hungUpRef.current,
                isCurrent: (current) => pcRef.current === current,
                setIceNote,
              });
              finishIceFailure(pc, startedAt);
              callLog('ICE', 'REMOTE SDP APPLIED — ICE IN PROGRESS');
            } else {
              stageLog('MONITOR_DECRYPT', {
                txid: signal.txid,
                type: 'ANSW',
                ok: false,
                reason: 'decrypt failed: empty payload',
              });
              answerAppliedRef.current = false;
            }
          } catch (e) {
            callLog('ERROR', `ANSW FAILED: ${e.message}`);
            stageLog('MONITOR_DECRYPT', {
              txid: signal.txid,
              type: 'ANSW',
              ok: false,
              reason: `decrypt failed: ${e.message}`,
            });
            if (!appliedRemote) answerAppliedRef.current = false;
          }
        }
      }, {
        ownInputAddresses: [userAddress, getChangeAddress(wif)].filter(Boolean),
      });
      monitorRef.current = monitor;
      if (hungUpRef.current) {
        monitor.disconnect();
        monitorRef.current = null;
        return;
      }
      monitor.connect();

      pc.onconnectionstatechange = () => {
        const s = pc.connectionState;
        callLog('ICE', `CONNECTION: ${s.toUpperCase()}`);
        if (s === 'connected') {
          setIceNote('');
          setCallState('connected');
          setConnectionRoute('direct');
          callLog('INFO', `DIRECT P2P ${isVideo ? 'VIDEO' : 'AUDIO'} LINK ESTABLISHED`);
          stageLog('WEBRTC_CONNECTED', { connection: s, elapsedMs: Date.now() - startedAt });
          logSelectedPair(pc);
        } else {
          stageLog('PEER_CONNECTION', { connection: s, elapsedMs: Date.now() - startedAt });
          if (s === 'failed') logIcePairs(pc, 'peer-connection-failed');
        }
      };

      let loggedChecking = false;
      pc.oniceconnectionstatechange = () => {
        const ice = pc.iceConnectionState;
        callLog('ICE', `ICE STATE: ${ice}`);
        stageLog('ICE_STATE', { ice, elapsedMs: Date.now() - startedAt });
        if ((ice === 'checking' || ice === 'connected') && !loggedChecking) {
          loggedChecking = true;
          logIcePairs(pc, `ice-${ice}`);
        }
        if (ice === 'failed') finishIceFailure(pc, startedAt);
        else if (ice === 'disconnected') logIcePairs(pc, `ice-${ice}`);
      };

      const thisPC = pc;
      noAnswerTimerRef.current = setTimeout(() => {
        if (hungUpRef.current || pcRef.current !== thisPC || thisPC.connectionState === 'connected') return;
        callLog('WARN', `NO ANSWER AFTER ${CALLER_NO_ANSWER_MS / 1000} SECONDS`);
        stageLog('CALL_TIMEOUT', { elapsedMs: Date.now() - startedAt, reason: 'no-answer', limitMs: CALLER_NO_ANSWER_MS });
        hangUp('no-answer');
      }, CALLER_NO_ANSWER_MS);
      callTimersRef.current.push(noAnswerTimerRef.current);

    } catch (e) {
      stageLog('CALL_FAILED', { direction: 'outgoing', error: e.message, elapsedMs: Date.now() - startedAt });
      callLog('ERROR', `OUTGOING CALL FAILED: ${e.message}`);
      hangUp('outgoing-failed');
    }
  }, [contact, wif, userAddress, network, privateKeyBytes, callType, setupRemoteStream, attachLocalVideo]);

  // ── INCOMING CALL ────────────────────────────────────────────────
  const answerIncomingCall = useCallback(async () => {
    if (!incomingSignal) return;
    if (incomingSignal.txid) {
      const built = claimHandledTx(incomingSignal.txid, 'answer-build', 'answerer');
      if (!built.claimed) {
        stageLog('MONITOR_TX', {
          txid: incomingSignal.txid,
          reason: 'busy',
          detail: 'already answered',
          firstPath: built.firstPath,
          secondPath: 'answer-build',
        });
        return;
      }
    }
    const caller = contact.urn || contact.address?.slice(0, 12);
    const startedAt = Date.now();
    callLog('INFO', '═══════════════════════════════════════');
    callLog('INFO', `INCOMING CALL FROM @${caller} VIA ELEKTRON MEMPOOL`, { address: contact.address, network });
    stageLog('CALL_START', { direction: 'incoming', peer: contact.address });

    try {
      setCallState('answering');

      let offerSDP, replyAddress, replyPKX, replyPKY, incomingVideo;

      {
        callLog('RX', 'DECRYPTING INCOMING RING...');
        const decrypted = await decryptCallSignal(incomingSignal, privateKeyBytes);
        if (!decrypted || decrypted.type !== 'RING') {
          callLog('ERROR', 'INVALID CALL SIGNAL');
          hangUp('invalid-signal');
          return;
        }
        callLog('SDP', `RING DECRYPTED — ${decrypted.sdp.length} bytes`);
        stageLog('RING_DECRYPTED', { bytes: decrypted.sdp.length, elapsedMs: Date.now() - startedAt });
        logSdpIce('remote-offer', decrypted.sdp);
        offerSDP = decrypted.sdp;
        incomingVideo = sdpHasVideo(decrypted.sdp);
        replyAddress = decrypted.callerAddress || contact.address;
        replyPKX = decrypted.callerPKX || contact.pkx;
        replyPKY = decrypted.callerPKY || contact.pky;
      }

      setHasVideo(incomingVideo);
      callLog('INFO', `CALL TYPE: ${incomingVideo ? 'VIDEO' : 'AUDIO'}`);

      setPermError(null);
      setCallState('permission');
      callLog('INFO', 'WAITING FOR PERMISSION BEFORE ANSW');
      let pc;
      let localStream;
      try {
        const conn = await createMediaConnection({
          video: incomingVideo,
          onWaiting: () => setCallState('permission'),
        });
        pc = conn.pc;
        localStream = conn.localStream;
        setHasVideo(!!conn.video);
        if (conn.fellBack) {
          setMediaNote('Camera was not available. Answering as audio only.');
          callLog('WARN', `CAMERA ${conn.cameraError?.code || 'UNAVAILABLE'} — ANSWERING AUDIO ONLY, ANSW NOT YET SENT`);
        }
      } catch (err) {
        setPermError(err?.code ? err : { code: 'failed', kind: 'mic', message: err.message });
        setCallState('permission');
        callLog('ERROR', `MEDIA NOT STARTED: ${err.code || ''} ${err.message}`);
        stageLog('MEDIA_PERMISSION', { ok: false, code: err.code || 'failed', kind: err.kind || 'mic' });
        return;
      }
      pcRef.current = pc;
      localStreamRef.current = localStream;
      setupRemoteStream(pc);
      if (localStream.getVideoTracks().length) attachLocalVideo(localStream);
      callLog('INFO', `MEDIA ACQUIRED — audio:${localStream.getAudioTracks().length} video:${localStream.getVideoTracks().length}`);
      attachIceLog(pc, startedAt, () => { relaySeenRef.current = true; });

      let loggedChecking = false;
      pc.onconnectionstatechange = () => {
        const s = pc.connectionState;
        callLog('ICE', `CONNECTION: ${s.toUpperCase()}`);
        if (s === 'connected') {
          setIceNote('');
          setCallState('connected');
          setConnectionRoute('direct');
          callLog('INFO', `DIRECT P2P ${incomingVideo ? 'VIDEO' : 'AUDIO'} LINK ESTABLISHED`);
          stageLog('WEBRTC_CONNECTED', { connection: s, elapsedMs: Date.now() - startedAt });
          logSelectedPair(pc);
        } else {
          stageLog('PEER_CONNECTION', { connection: s, elapsedMs: Date.now() - startedAt });
          if (s === 'failed') logIcePairs(pc, 'peer-connection-failed');
        }
      };
      pc.oniceconnectionstatechange = () => {
        const ice = pc.iceConnectionState;
        callLog('ICE', `ICE STATE: ${ice}`);
        stageLog('ICE_STATE', { ice, elapsedMs: Date.now() - startedAt });
        if ((ice === 'checking' || ice === 'connected') && !loggedChecking) {
          loggedChecking = true;
          logIcePairs(pc, `ice-${ice}`);
        }
        if (ice === 'failed') finishIceFailure(pc, startedAt);
        else if (ice === 'disconnected') logIcePairs(pc, `ice-${ice}`);
      };

      const answerSDP = await createAnswer(pc, offerSDP);
      logRemoteSections(pc, 'remote-offer');
      await logIcePairs(pc, 'after-set-remote');
      await logAddRemoteCandidates(pc, offerSDP);
      await logIcePairs(pc, 'after-add-candidate');
      callLog('SDP', `ANSWER READY — ${answerSDP.length} bytes`);
      stageLog('ANSW_CREATED', {
        bytes: answerSDP.length,
        candidates: (answerSDP.match(/a=candidate/g) || []).length,
        relay: answerSDP.includes('relay'),
        ...sdpTrimReport(answerSDP),
        codecs: countCodecs(answerSDP),
        elapsedMs: Date.now() - startedAt,
      });
      logSdpIce('local-answer', answerSDP);
      logCandidateDiff(answerSDP);

      // Log ICE candidates in the SDP for debugging
      const candidateCount = (answerSDP.match(/a=candidate/g) || []).length;
      const hasRelay = answerSDP.includes('relay');
      callLog('ICE', `SDP CONTAINS ${candidateCount} CANDIDATES (relay: ${hasRelay})`);

      if (!replyPKX || !replyPKY) {
        callLog('ERROR', 'NO CALLER KEYS — CANNOT ENCRYPT ANSW');
        hangUp('missing-caller-keys');
        return;
      }
      callLog('TX', 'BROADCASTING ANSW VIA ELEKTRON MEMPOOL...');
      try {
        const answResult = await broadcastAnswer(replyAddress, replyPKX, replyPKY, answerSDP, wif, network, incomingSignal?.txid || null);
        callLog('TX', 'ANSW BROADCAST SUCCESS', { txid: answResult?.txid });
        stageLog('ANSW_BROADCAST', { ok: true, txid: answResult?.txid || null, elapsedMs: Date.now() - startedAt });
        stageLog('ANSWERER_WAITING', {
          txid: answResult?.txid || null,
          connection: pc.connectionState,
          ice: pc.iceConnectionState,
        });
        setCallState('connecting');
        connectingRef.current = true;
        armIceWatch({
          pc,
          startedAt,
          timers: callTimersRef.current,
          isHungUp: () => hungUpRef.current,
          isCurrent: (current) => pcRef.current === current,
          setIceNote,
        });
        finishIceFailure(pc, startedAt);
      } catch (e) {
        const msg = e.message || '';
          callLog('ERROR', `ANSW BROADCAST FAILED: ${msg}`);
          stageLog('ANSW_BROADCAST', { ok: false, error: msg, elapsedMs: Date.now() - startedAt });
        if (msg.includes('pending') || msg.includes('fee_too_low') || msg.includes('confirm') || msg.includes('Try again')) {
          callLog('WARN', 'RETRYING IN 3 SECONDS...');
          await new Promise(r => setTimeout(r, 3000));
          if (hungUpRef.current) return;
          const retryResult = await broadcastAnswer(replyAddress, replyPKX, replyPKY, pc.localDescription?.sdp || answerSDP, wif, network, incomingSignal?.txid || null);
          callLog('TX', 'ANSW RETRY SUCCESS', { txid: retryResult?.txid });
          stageLog('ANSW_BROADCAST', { ok: true, txid: retryResult?.txid || null, retry: true, elapsedMs: Date.now() - startedAt });
          stageLog('ANSWERER_WAITING', {
            txid: retryResult?.txid || null,
            connection: pc.connectionState,
            ice: pc.iceConnectionState,
            retry: true,
          });
          setCallState('connecting');
          connectingRef.current = true;
          armIceWatch({
            pc,
            startedAt,
            timers: callTimersRef.current,
            isHungUp: () => hungUpRef.current,
            isCurrent: (current) => pcRef.current === current,
            setIceNote,
          });
          finishIceFailure(pc, startedAt);
        } else {
          throw e;
        }
      }

      const thisPC = pc;
      callTimersRef.current.push(setTimeout(() => {
        if (hungUpRef.current || pcRef.current !== thisPC || thisPC.connectionState === 'connected') return;
        callLog('WARN', 'CONNECTION TIMEOUT 90s');
        stageLog('CALL_TIMEOUT', { elapsedMs: Date.now() - startedAt, reason: 'connection-timeout' });
        hangUp('connection-timeout');
      }, CONNECTION_TIMEOUT_MS));

    } catch (e) {
      stageLog('CALL_FAILED', { direction: 'incoming', error: e.message, elapsedMs: Date.now() - startedAt });
      callLog('ERROR', `INCOMING CALL FAILED: ${e.message}`);
      hangUp('incoming-failed');
    }
  }, [incomingSignal, contact, wif, network, privateKeyBytes, setupRemoteStream, attachLocalVideo]);

  // Start call on mount
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (isIncoming) answerIncomingCall();
    else initiateOutgoingCall();
  }, []);

  // Hang up
  const hangUp = useCallback((reason = 'user') => {
    if (hungUpRef.current) return;
    hungUpRef.current = true;
    const why = typeof reason === 'string' && reason ? reason : 'user';
    callLog('INFO', `HANGUP — ${Math.floor(duration / 60)}m ${duration % 60}s — ${why}`);
    stageLog('CALL_END', { durationSec: duration, reason: why });
    stageLog('UI_RESET', { reason: why, surface: 'call' });
    callTimersRef.current.forEach((id) => clearTimeout(id));
    callTimersRef.current = [];
    noAnswerTimerRef.current = null;
    if (monitorRef.current) {
      monitorRef.current.disconnect();
      monitorRef.current = null;
    }
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    if (analyserRef.current?.ctx) analyserRef.current.ctx.close().catch(() => {});
    cleanupCall(pcRef.current, localStreamRef.current);
    clearInterval(timerRef.current);
    // Exit fullscreen if active
    exitFullscreen();
    setCallState('ended');
    if (audioCtxRef.current) audioCtxRef.current.close().catch(() => {});
    setTimeout(() => onEnd(duration), 1000);
  }, [onEnd, duration]);

  hangUpRef.current = hangUp;

  // Tab visibility warning
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && callState === 'connected') {
        callLog('WARN', 'TAB IN BACKGROUND — CALL MAY DROP');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [callState]);

  // Toggle mute
  const toggleMute = useCallback(() => {
    if (localStreamRef.current) {
      const track = localStreamRef.current.getAudioTracks()[0];
      if (track) {
        track.enabled = !track.enabled;
        setMuted(!track.enabled);
        callLog('INFO', track.enabled ? 'MIC UNMUTED' : 'MIC MUTED');
      }
    }
  }, []);

  // Toggle camera
  const toggleCam = useCallback(() => {
    if (localStreamRef.current) {
      const track = localStreamRef.current.getVideoTracks()[0];
      if (track) {
        track.enabled = !track.enabled;
        setCamOff(!track.enabled);
        callLog('INFO', track.enabled ? 'CAMERA ON' : 'CAMERA OFF');
      }
    }
  }, []);

  // Fullscreen toggle
  const toggleFullscreen = useCallback(() => {
    if (!containerRef.current || !fullscreenSupported()) return;
    if (fullscreenActive()) {
      exitFullscreen().then(() => setIsFullscreen(false));
    } else {
      enterFullscreen(containerRef.current).then((ok) => setIsFullscreen(!!ok));
    }
  }, []);

  useEffect(() => {
    const handler = () => setIsFullscreen(fullscreenActive());
    document.addEventListener('fullscreenchange', handler);
    document.addEventListener('webkitfullscreenchange', handler);
    return () => {
      document.removeEventListener('fullscreenchange', handler);
      document.removeEventListener('webkitfullscreenchange', handler);
    };
  }, []);

  const formatTime = (s) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  };

  const bars = 12;
  const activeBars = Math.floor((audioLevel / 100) * bars);
  const isActuallyConnected = callState === 'connected' ||
    (pcRef.current?.connectionState === 'connected' && callState !== 'ended');

  // Permission error screen
  if (permError) {
    return (
      <div className="flex flex-col items-center justify-center py-8 px-4" data-testid="call-perm-error">
        <div className="w-16 h-16 rounded-full border-2 border-red-600/40 bg-red-950/30 flex items-center justify-center mb-4">
          <FiAlertTriangle size={28} className="text-red-400" />
        </div>
        <p className="text-sm font-mono text-red-400 mb-2 text-center">
          {(permError.kind === 'camera' ? 'CAMERA' : 'MICROPHONE')} {String(permError.code || 'error').toUpperCase()}
        </p>
        <p className="text-[10px] font-mono text-red-300/80 text-center max-w-[280px] mb-4">
          {permissionMessage(permError)} No call signal was sent.
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => { setPermError(null); if (isIncoming) answerIncomingCall(); else initiateOutgoingCall(); }}
            className="min-h-[44px] px-4 py-2 rounded border border-green-600/40 text-green-400 text-[10px] font-mono"
            data-testid="call-perm-retry">
            RETRY
          </button>
          <button type="button" onClick={() => hangUp('dismissed')}
            className="min-h-[44px] px-4 py-2 rounded border border-green-900/30 text-green-500 text-[10px] font-mono"
            data-testid="call-perm-dismiss">
            DISMISS
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef}
         className={`relative flex flex-col ${isFullscreen ? 'bg-black w-full h-full' : ''}`}
         data-testid="active-call-inline">
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Video area — shown when call has video */}
      {hasVideo ? (
        <div className="relative bg-black flex-1 min-h-[200px]" data-testid="call-video-area">
          {/* Remote video (full area) */}
          <video ref={remoteVideoRef} autoPlay playsInline
            className="w-full h-full object-contain"
            style={{ minHeight: isFullscreen ? '100vh' : 200, filter: 'brightness(0.95)' }}
            data-testid="call-remote-video" />

          {/* Waiting overlay when not connected */}
          {!isActuallyConnected && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60">
              <div className="text-center">
                <div className={`w-16 h-16 rounded-full overflow-hidden border-2 mx-auto mb-2 ${
                  callState === 'waiting' || callState === 'answering' ? 'border-green-500 animate-pulse' : 'border-green-900/40'
                }`}>
                  {resolveImageUrl(contact.image) ? (
                    <img src={resolveImageUrl(contact.image)} alt=""
                         className="w-full h-full object-cover"
                         style={{ filter: 'saturate(0.3) brightness(0.8)' }}
                         onError={e => { e.target.style.display = 'none'; }} />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-green-950/50 text-green-600 text-lg font-mono">
                      {(contact.urn || '?')[0].toUpperCase()}
                    </div>
                  )}
                </div>
                <p className="text-[10px] font-mono text-green-400 animate-pulse">
                  {callState === 'permission' && 'WAITING FOR PERMISSION...'}
                  {callState === 'initiating' && 'PREPARING MEDIA...'}
                  {callState === 'broadcasting' && 'BROADCASTING SIGNAL...'}
                  {callState === 'waiting' && 'SCANNING FOR RESPONSE...'}
                  {callState === 'answering' && 'LOCKING FREQUENCY...'}
                  {callState === 'connecting' && 'ESTABLISHING DIRECT LINK...'}
                  {callState === 'ended' && !iceNote && 'SIGNAL LOST'}
                </p>
                {iceNote && (
                  <p className="mt-2 text-[10px] font-mono text-amber-200" data-testid="ice-stuck" role="status">
                    {iceNote}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Local video preview (picture-in-picture) */}
          <div className={`absolute top-2 right-2 w-24 h-18 rounded overflow-hidden border border-green-700/40 bg-black ${camOff ? 'opacity-50' : ''}`}
               data-testid="call-local-video-pip">
            <video ref={localVideoRef} autoPlay playsInline muted
              className="w-full h-full object-cover"
              style={{ transform: 'scaleX(-1)' }} />
            {camOff && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/70">
                <FiVideoOff size={14} className="text-red-400" />
              </div>
            )}
          </div>

          {/* HUD overlay for connected state */}
          {isActuallyConnected && (
            <div className="absolute top-2 left-2 flex items-center gap-2">
              <span className="text-[9px] font-mono text-green-400 bg-black/50 px-1.5 py-0.5 rounded"
                    data-testid="call-duration">
                {formatTime(duration)}
              </span>
              <span className="flex items-center gap-1 text-[8px] font-mono text-green-500/60 bg-black/50 px-1.5 py-0.5 rounded">
                <FiWifi size={8} /> P2P ENCRYPTED
              </span>
            </div>
          )}
        </div>
      ) : (
        /* Audio-only view */
        <div className="flex flex-col items-center py-6 px-4">
          <div className={`w-20 h-20 rounded-full overflow-hidden border-2 mb-3 ${
            callState === 'waiting' || callState === 'answering' ? 'border-green-500 animate-pulse' :
            isActuallyConnected ? 'border-green-400' : 'border-green-900/40'
          }`}>
            {resolveImageUrl(contact.image) ? (
              <img src={resolveImageUrl(contact.image)} alt=""
                   className="w-full h-full object-cover"
                   style={{ filter: 'saturate(0.3) brightness(0.8) sepia(0.2)' }}
                   onError={e => { e.target.style.display = 'none'; }} />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-green-950/50 text-green-600 text-xl font-mono">
                {(contact.urn || '?')[0].toUpperCase()}
              </div>
            )}
          </div>

          <p className="text-sm font-mono text-green-400 mb-1">
            {contact.urn || `${contact.address?.slice(0, 12)}...`}
          </p>

          <p className={`text-[9px] font-mono tracking-[0.2em] mb-2 ${
            isActuallyConnected ? 'text-green-400' :
            callState === 'ended' ? 'text-red-400' :
            'text-amber-400 animate-pulse'
          }`}>
            {isActuallyConnected && (connectionRoute === 'direct' ? 'CONNECTED — DIRECT P2P' : 'CONNECTED')}
            {!isActuallyConnected && callState === 'permission' && 'WAITING FOR PERMISSION...'}
            {!isActuallyConnected && callState === 'initiating' && 'PREPARING MEDIA...'}
            {mediaNote && <span className="block text-amber-200/90 normal-case tracking-normal mt-1">{mediaNote}</span>}
            {!isActuallyConnected && callState === 'broadcasting' && 'BROADCASTING SIGNAL...'}
            {!isActuallyConnected && callState === 'waiting' && 'WAITING FOR ANSWER...'}
            {!isActuallyConnected && callState === 'answering' && 'ANSWERING...'}
            {!isActuallyConnected && callState === 'connecting' && 'ESTABLISHING DIRECT LINK...'}
            {!isActuallyConnected && callState === 'ended' && !iceNote && 'SIGNAL LOST'}
            {iceNote && <span className="block text-amber-200 normal-case tracking-normal mt-1" data-testid="ice-stuck" role="status">{iceNote}</span>}
          </p>

          {isActuallyConnected && (
            <div className="flex items-center gap-1.5 mb-1 text-green-400/70">
              <div className="w-1.5 h-1.5 rounded-full bg-green-400" />
              <span className="text-[8px] font-mono tracking-wider">P2P</span>
            </div>
          )}

          {isActuallyConnected && (
            <p className="text-lg font-mono text-green-300 tabular-nums" data-testid="call-duration">
              {formatTime(duration)}
            </p>
          )}

          {isActuallyConnected && (
            <div className="flex items-end gap-0.5 h-6 mt-3" data-testid="call-vu-meter">
              {Array.from({ length: bars }).map((_, i) => (
                <div key={i} className="w-2 rounded-sm transition-all duration-75"
                  style={{
                    height: i < activeBars ? `${Math.max(4, (i + 1) / bars * 24)}px` : '4px',
                    backgroundColor: i < activeBars
                      ? (i < bars * 0.6 ? '#22c55e' : i < bars * 0.8 ? '#eab308' : '#ef4444')
                      : '#1a3a1a',
                  }} />
              ))}
            </div>
          )}

          {isActuallyConnected && (
            <div className="flex items-center gap-1 mt-2 text-[8px] font-mono text-green-600/60">
              <FiWifi size={10} /> P2P ENCRYPTED
            </div>
          )}
        </div>
      )}

      {/* Control bar */}
      <div className="flex items-center justify-center gap-4 py-3 px-4 border-t border-green-900/20 bg-black/40"
           data-testid="call-controls">
        {/* Mic toggle */}
        {isActuallyConnected && (
          <button onClick={toggleMute}
            className={`w-10 h-10 rounded-full border-2 flex items-center justify-center transition-all ${
              muted ? 'bg-red-900/40 border-red-600/40' : 'bg-green-900/20 border-green-700/30'
            }`}
            data-testid="call-mute-btn"
            title={muted ? 'Unmute microphone' : 'Mute microphone'}>
            {muted ? <FiMicOff size={16} className="text-red-400" /> : <FiMic size={16} className="text-green-400" />}
          </button>
        )}

        {/* Camera toggle — only when video */}
        {isActuallyConnected && hasVideo && (
          <button onClick={toggleCam}
            className={`w-10 h-10 rounded-full border-2 flex items-center justify-center transition-all ${
              camOff ? 'bg-red-900/40 border-red-600/40' : 'bg-green-900/20 border-green-700/30'
            }`}
            data-testid="call-cam-btn"
            title={camOff ? 'Turn camera on' : 'Turn camera off'}>
            {camOff ? <FiVideoOff size={16} className="text-red-400" /> : <FiVideo size={16} className="text-green-400" />}
          </button>
        )}

        {/* Hang up */}
        <button onClick={() => hangUp('user')}
          className="w-12 h-12 rounded-full bg-red-900/60 border-2 border-red-600/40 flex items-center justify-center hover:bg-red-800/60 transition-all"
          data-testid="call-hangup-btn">
          <FiPhoneOff size={20} className="text-red-400" />
        </button>

        {/* Fullscreen — only when video */}
        {hasVideo && fullscreenSupported() && (
          <button onClick={toggleFullscreen}
            className="w-10 h-10 rounded-full border-2 border-green-700/30 bg-green-900/20 flex items-center justify-center hover:bg-green-900/40 transition-all"
            data-testid="call-fullscreen-btn"
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
            {isFullscreen
              ? <FiMinimize size={16} className="text-green-400" />
              : <FiMaximize size={16} className="text-green-400" />}
          </button>
        )}
      </div>
    </div>
  );
}
