import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import PhoneDialer from '../components/PhoneDialer';
import ActiveCall from '../components/ActiveCall';
import IncomingCallAlert from '../components/IncomingCallAlert';
import CallSettings from '../components/CallSettings';
import SignalingKeyStatus from '../components/SignalingKeyStatus';
import { loadOrCreateIdentity } from '../storage/keys';
import { loadSettings, loadGreeting } from '../storage/settings';
import { addVoicemail, listVoicemails, deleteVoicemail } from '../storage/voicemail';
import { addContact, loadContacts, removeContact, toDialerContact } from '../contacts/contacts';
import { decodePulseId, pulseIdFailure, pulseIdFailureMessage } from '../contacts/pulseId';
import PulseIdCard from '../components/PulseIdCard';
import QrScanner from '../components/QrScanner';
import { createCallMonitor, decryptCallSignal } from '../signaling/webrtcPhone';
import { isCallBusy } from '../signaling/signalGate';
import { addCallRecord, updateCallDuration, getCallHistory } from '../phone/callHistory';
import { callLog, stageLog } from '../phone/callDebugLog';
import { unlockCallAudio } from '../phone/callTones';
import CallDebugPanel from '../components/CallDebugPanel';
import { getChainParams } from '../config/chain';
import { APP_NAME, APP_TAGLINE, APP_DESCRIPTION } from '../config/brand';

const TABS = ['call', 'history', 'voicemail', 'settings'];

export default function PulseApp() {
  const chain = getChainParams();
  const [identity, setIdentity] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [tab, setTab] = useState('call');
  const [dialerOpen, setDialerOpen] = useState(false);
  const [activeCall, setActiveCall] = useState(null);
  const [incoming, setIncoming] = useState(null);
  const [history, setHistory] = useState([]);
  const [voicemails, setVoicemails] = useState([]);
  const [form, setForm] = useState({ name: '', address: '', pkx: '', pky: '' });
  const [pasteId, setPasteId] = useState('');
  const [scanning, setScanning] = useState(false);
  const activeCallRef = useRef(null);
  const incomingRef = useRef(null);
  const contactsRef = useRef([]);
  const identityRef = useRef(null);
  const recentRef = useRef(new Map());
  const callRecordRef = useRef(null);

  useEffect(() => {
    let done = false;
    const onGesture = () => {
      if (done) return;
      unlockCallAudio().then((ok) => {
        if (!ok) return;
        done = true;
        document.removeEventListener('pointerdown', onGesture, true);
        document.removeEventListener('keydown', onGesture, true);
      });
    };
    document.addEventListener('pointerdown', onGesture, true);
    document.addEventListener('keydown', onGesture, true);
    return () => {
      document.removeEventListener('pointerdown', onGesture, true);
      document.removeEventListener('keydown', onGesture, true);
    };
  }, []);

  useEffect(() => { activeCallRef.current = activeCall; }, [activeCall]);
  useEffect(() => { incomingRef.current = incoming; }, [incoming]);
  useEffect(() => { contactsRef.current = contacts; }, [contacts]);
  useEffect(() => { identityRef.current = identity; }, [identity]);

  const refreshLists = useCallback(() => {
    setContacts(loadContacts());
    setHistory(getCallHistory());
    listVoicemails().then(setVoicemails).catch(() => {});
  }, []);

  useEffect(() => {
    try {
      setIdentity(loadOrCreateIdentity());
    } catch (e) {
      toast.error(e.message || 'Could not create a signaling key');
    }
    refreshLists();
  }, [refreshLists]);

  const findContact = useCallback((addresses) => {
    const list = contactsRef.current;
    for (const addr of addresses) {
      if (!addr) continue;
      const hit = list.find((c) => c.address === addr);
      if (hit) return hit;
    }
    return null;
  }, []);

  useEffect(() => {
    if (!identity) return undefined;
    const monitor = createCallMonitor(identity.address, chain.id, async (signal) => {
      if (signal.type !== 'RING') return;
      const phase = incomingRef.current ? 'ringing' : activeCallRef.current ? 'active' : 'idle';
      if (isCallBusy(phase)) {
        stageLog('MONITOR_TX', { txid: signal.txid, reason: 'busy', type: 'RING' });
        callLog('WARN', `busy — ignoring RING ${signal.txid}`);
        return;
      }
      stageLog('RING_OBSERVED', { txid: signal.txid, from: signal.from, dust: signal.dustValue });
      const me = identityRef.current;
      if (!me) return;
      const own = new Set([me.address, me.changeAddress].filter(Boolean));
      const signalAddresses = [signal.from, ...(signal.inputAddresses || [])];
      if (signalAddresses.some((addr) => own.has(addr))) return;

      const now = Date.now();
      const last = recentRef.current.get(signal.from);
      if (last && now - last < 10000) return;
      recentRef.current.set(signal.from, now);

      let callerAddr = signal.from;
      let callerPKX = null;
      let callerPKY = null;
      try {
        const decrypted = await decryptCallSignal(signal, me.privateKeyBytes);
        if (decrypted?.rejected) return;
        if (!decrypted) {
          stageLog('MONITOR_DECRYPT', {
            txid: signal.txid,
            type: 'RING',
            ok: false,
            reason: 'decrypt failed: empty payload',
          });
        } else {
          stageLog('MONITOR_DECRYPT', { txid: signal.txid, type: 'RING', ok: true });
          if (decrypted.callerAddress) {
            callerAddr = decrypted.callerAddress;
            callerPKX = decrypted.callerPKX;
            callerPKY = decrypted.callerPKY;
          }
        }
      } catch (e) {
        stageLog('MONITOR_DECRYPT', {
          txid: signal.txid,
          type: 'RING',
          ok: false,
          reason: `decrypt failed: ${e.message}`,
        });
      }

      const known = findContact([callerAddr, signal.from, ...(signal.inputAddresses || [])]);
      const callerInfo = known
        ? { ...toDialerContact(known), pkx: callerPKX || known.pkx, pky: callerPKY || known.pky }
        : {
          address: callerAddr,
          urn: `${callerAddr.slice(0, 8)}…`,
          name: `${callerAddr.slice(0, 8)}…`,
          image: null,
          pkx: callerPKX,
          pky: callerPKY,
          hasKeys: !!(callerPKX && callerPKY),
        };

      const settings = loadSettings();
      if (!settings.accept_calls && !settings.answering_machine_enabled) {
        callLog('INFO', `BLOCKED RING FROM ${callerInfo.urn}`);
        addCallRecord({
          type: 'missed',
          contactUrn: callerInfo.urn,
          contactAddress: callerInfo.address,
          contactImage: callerInfo.image,
          status: 'declined',
          network: chain.id,
        });
        setHistory(getCallHistory());
        return;
      }

      if (!settings.accept_calls && settings.answering_machine_enabled) {
        callLog('INFO', `ANSWERING MACHINE TAKING CALL FROM ${callerInfo.urn}`);
        let greetingUrl = null;
        try {
          const blob = await loadGreeting();
          if (blob) greetingUrl = URL.createObjectURL(blob);
        } catch { /* beep only */ }
        const record = addCallRecord({
          type: 'incoming',
          contactUrn: callerInfo.urn,
          contactAddress: callerInfo.address,
          status: 'completed',
          network: chain.id,
        });
        callRecordRef.current = record;
        setActiveCall({
          contact: callerInfo,
          isIncoming: true,
          incomingSignal: signal,
          callType: 'audio',
          answeringMachine: {
            greetingUrl,
            maxSeconds: settings.answering_machine_max_seconds || 15,
            onRecorded: async (blob) => {
              await addVoicemail({
                fromAddress: callerInfo.address,
                fromName: callerInfo.urn,
                blob,
                direction: 'in',
              });
              refreshLists();
              toast.success('Voicemail saved on this device');
            },
          },
        });
        return;
      }

      setIncoming({ signal, callerInfo });
      callLog('INFO', `Incoming call from ${callerInfo.urn}`);
    }, {
      logActivity: true,
      ownInputAddresses: [identity.address, identity.changeAddress].filter(Boolean),
    });
    monitor.connect();
    return () => monitor.disconnect();
  }, [identity, chain.id, findContact, refreshLists]);

  const startOutgoing = (contact, callType) => {
    const record = addCallRecord({
      type: 'outgoing',
      contactUrn: contact.urn || contact.name,
      contactAddress: contact.address,
      contactImage: contact.image || contact.avatar,
      status: 'completed',
      network: chain.id,
    });
    callRecordRef.current = record;
    setDialerOpen(false);
    setActiveCall({
      contact,
      isIncoming: false,
      incomingSignal: null,
      callType,
      answeringMachine: null,
    });
  };

  const endCall = (duration) => {
    if (callRecordRef.current) updateCallDuration(callRecordRef.current.id, duration || 0);
    callRecordRef.current = null;
    setActiveCall(null);
    refreshLists();
  };

  const acceptIncoming = () => {
    if (!incoming) return;
    const { signal, callerInfo } = incoming;
    const record = addCallRecord({
      type: 'incoming',
      contactUrn: callerInfo.urn,
      contactAddress: callerInfo.address,
      contactImage: callerInfo.image,
      status: 'completed',
      network: chain.id,
    });
    callRecordRef.current = record;
    setIncoming(null);
    setActiveCall({
      contact: callerInfo,
      isIncoming: true,
      incomingSignal: signal,
      callType: 'audio',
      answeringMachine: null,
    });
  };

  const declineIncoming = (status) => {
    if (incoming) {
      addCallRecord({
        type: 'missed',
        contactUrn: incoming.callerInfo.urn,
        contactAddress: incoming.callerInfo.address,
        status,
        network: chain.id,
      });
    }
    setIncoming(null);
    refreshLists();
  };

  const onSendVoicemail = async (contact, blob) => {
    await addVoicemail({
      fromAddress: contact.address,
      fromName: contact.urn || contact.name,
      blob,
      direction: 'out',
    });
    refreshLists();
    toast.success('Voicemail saved on this device');
  };

  const saveIdText = (text) => {
    const parsed = decodePulseId(text);
    if (!parsed) {
      toast.error(pulseIdFailureMessage(pulseIdFailure(text)));
      return;
    }
    if (parsed.address === identity.address) {
      toast.error('That ID is this device');
      return;
    }
    addContact(parsed);
    setPasteId('');
    setScanning(false);
    refreshLists();
    toast.success(`Saved ${parsed.name || 'Pulse ID'}`);
  };

  const submitContact = (e) => {
    e.preventDefault();
    if (!form.address.trim() || !form.pkx.trim() || !form.pky.trim()) {
      toast.error('Address and both public key halves are required');
      return;
    }
    addContact(form);
    setForm({ name: '', address: '', pkx: '', pky: '' });
    refreshLists();
    toast.success('Contact saved');
  };

  const playVm = (row) => {
    if (!row.blob) return;
    const url = URL.createObjectURL(row.blob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    audio.play().catch(() => toast.error('Playback failed'));
  };

  if (!identity) {
    return <div className="p-8 text-amber-200 font-mono text-sm">Preparing signaling key…</div>;
  }

  return (
    <div className="min-h-screen bg-[#070b07] text-green-100">
      <header className="border-b border-green-900/40 px-4 py-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-mono tracking-[0.35em] text-amber-400/80">{APP_NAME.toUpperCase()}</p>
          <h1 className="text-lg font-mono text-green-300">{APP_TAGLINE}</h1>
        </div>
        <p className="text-[10px] font-mono text-green-700 max-w-sm text-right">
          {APP_DESCRIPTION} Signals ride the Elektron mempool. Once the call connects, media is peer to peer.
        </p>
      </header>

      <main className="max-w-5xl mx-auto p-4 grid gap-4 lg:grid-cols-[280px_1fr]">
        <SignalingKeyStatus identity={identity} onImported={(next) => { setIdentity(next); refreshLists(); }} />

        <section className="min-h-[480px] rounded-lg border border-green-900/40 bg-black/30">
          <nav className="flex border-b border-green-900/40">
            {TABS.map((id) => (
              <button key={id} type="button" onClick={() => setTab(id)}
                className={`flex-1 py-2 text-[10px] font-mono tracking-widest uppercase ${
                  tab === id ? 'text-green-300 bg-green-950/40' : 'text-green-800'
                }`}>
                {id}
              </button>
            ))}
          </nav>

          {tab === 'call' && (
            <div className="p-4">
              {activeCall ? (
                <>
                <ActiveCall
                  contact={activeCall.contact}
                  wif={identity.wif}
                  userAddress={identity.address}
                  userPKX={identity.pkx}
                  userPKY={identity.pky}
                  network={chain.id}
                  privateKeyBytes={identity.privateKeyBytes}
                  isIncoming={activeCall.isIncoming}
                  incomingSignal={activeCall.incomingSignal}
                  callType={activeCall.callType}
                  answeringMachine={activeCall.answeringMachine}
                  onEnd={endCall}
                />
                <CallDebugPanel />
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-[11px] font-mono tracking-widest text-green-400">RECENT IDS</h2>
                    <button type="button" onClick={() => setDialerOpen(true)}
                      className="min-h-[44px] px-3 py-1.5 rounded border border-green-600/40 text-[10px] font-mono text-green-300"
                      data-testid="open-dialer">
                      OPEN DIALER
                    </button>
                  </div>
                  <PulseIdCard identity={identity} />
                  <div className="mb-4 space-y-2">
                    <p className="text-[10px] font-mono text-green-500">ADD A PULSE ID</p>
                    <textarea
                      value={pasteId}
                      onChange={(e) => setPasteId(e.target.value)}
                      placeholder="Paste a pulse://id?… link"
                      className="w-full h-16 bg-black/40 border border-green-900/40 rounded px-2 py-2 text-[11px] font-mono text-green-200"
                      data-testid="paste-pulse-id"
                    />
                    <div className="flex gap-2">
                      <button type="button" onClick={() => saveIdText(pasteId)}
                        className="min-h-[44px] flex-1 rounded border border-green-700/40 text-[10px] font-mono text-green-300">
                        SAVE PASTED ID
                      </button>
                      <button type="button" onClick={() => setScanning((v) => !v)}
                        className="min-h-[44px] flex-1 rounded border border-amber-700/40 text-[10px] font-mono text-amber-200"
                        data-testid="scan-pulse-id">
                        {scanning ? 'CLOSE CAMERA' : 'SCAN QR'}
                      </button>
                    </div>
                    {scanning && (
                      <QrScanner
                        onResult={saveIdText}
                        onClose={() => setScanning(false)}
                      />
                    )}
                  </div>
                  {contacts.length === 0 && (
                    <p className="text-[10px] font-mono text-green-800 mb-3">No recent IDs. Scan or paste someone&apos;s Pulse ID to call them.</p>
                  )}
                  <ul className="space-y-2 mb-4">
                    {contacts.map((c) => (
                      <li key={c.address} className="flex items-center justify-between gap-2 border border-green-900/30 rounded px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-mono text-green-300 truncate">{c.emoji ? `${c.emoji} ` : ''}{c.name}{c.handle ? ` · ${c.handle}` : ''}</p>
                          {c.note ? <p className="text-[9px] font-mono text-green-600 truncate">{c.note}</p> : null}
                          <p className="text-[9px] font-mono text-green-800 truncate" data-testid="contact-address">{c.address}</p>
                        </div>
                        <button type="button" onClick={() => { removeContact(c.address); refreshLists(); }}
                          className="min-h-[44px] text-[9px] font-mono text-red-700">REMOVE</button>
                      </li>
                    ))}
                  </ul>
                  <details className="text-[10px] font-mono text-green-700">
                    <summary className="cursor-pointer min-h-[44px] flex items-center">Enter an address and key by hand</summary>
                    <form onSubmit={submitContact} className="grid gap-2 mt-2" data-testid="add-contact">
                      <input className="bg-black/40 border border-green-900/40 rounded px-2 py-2 text-[11px] font-mono" placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                      <input className="bg-black/40 border border-green-900/40 rounded px-2 py-2 text-[11px] font-mono" placeholder="Signaling address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                      <input className="bg-black/40 border border-green-900/40 rounded px-2 py-2 text-[11px] font-mono" placeholder="Encryption PKX (hex)" value={form.pkx} onChange={(e) => setForm({ ...form, pkx: e.target.value })} />
                      <input className="bg-black/40 border border-green-900/40 rounded px-2 py-2 text-[11px] font-mono" placeholder="Encryption PKY (hex)" value={form.pky} onChange={(e) => setForm({ ...form, pky: e.target.value })} />
                      <button type="submit" className="min-h-[44px] rounded border border-green-700/40 text-[10px] font-mono text-green-300">SAVE</button>
                    </form>
                  </details>
                </>
              )}
            </div>
          )}

          {tab === 'history' && (
            <ul className="p-4 space-y-2">
              {history.length === 0 && <li className="text-[10px] font-mono text-green-800">No calls yet.</li>}
              {history.map((h) => (
                <li key={h.id} className="text-[10px] font-mono text-green-400 border-b border-green-950 py-1">
                  {h.type} · {h.contactUrn} · {h.status} · {h.duration || 0}s
                </li>
              ))}
            </ul>
          )}

          {tab === 'voicemail' && (
            <ul className="p-4 space-y-2">
              <li className="text-[9px] font-mono text-green-800 mb-2">
                Recordings stay on this device. A live answering-machine message is captured from the WebRTC audio after the call connects. A dialer voicemail is a local recording only — an Elektron signaling packet is too small to carry audio, and {APP_NAME} has no upload server.
              </li>
              {voicemails.length === 0 && <li className="text-[10px] font-mono text-green-800">No messages.</li>}
              {voicemails.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-2 border border-green-900/30 rounded px-3 py-2">
                  <div>
                    <p className="text-[11px] font-mono text-green-300">{row.direction === 'out' ? 'Left for' : 'From'} {row.fromName || row.fromAddress}</p>
                    <p className="text-[9px] font-mono text-green-800">{new Date(row.createdAt).toLocaleString()}</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => playVm(row)} className="text-[9px] font-mono text-green-400">PLAY</button>
                    <button type="button" onClick={() => deleteVoicemail(row.id).then(refreshLists)} className="text-[9px] font-mono text-red-700">DELETE</button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {tab === 'settings' && (
            <div className="p-4 space-y-4">
              <CallSettings />
              <CallDebugPanel />
            </div>
          )}
        </section>
      </main>

      <PhoneDialer
        isOpen={dialerOpen && !activeCall}
        onClose={() => setDialerOpen(false)}
        contacts={contacts.map(toDialerContact)}
        onCall={startOutgoing}
        onSendVoicemail={onSendVoicemail}
      />

      {incoming && !activeCall && (
        <IncomingCallAlert
          caller={incoming.callerInfo}
          signal={incoming.signal}
          onAccept={acceptIncoming}
          onDecline={() => declineIncoming('declined')}
          onMissed={() => declineIncoming('missed')}
        />
      )}
    </div>
  );
}
