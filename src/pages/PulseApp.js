import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FiClock, FiGrid, FiUser, FiUsers } from 'react-icons/fi';
import PhoneDialer from '../components/PhoneDialer';
import ActiveCall from '../components/ActiveCall';
import IncomingCallAlert from '../components/IncomingCallAlert';
import CalleeFundPrompt, { CalleeBalanceCheck } from '../components/CalleeFundPrompt';
import CallSettings from '../components/CallSettings';
import RingPushSettings from '../components/RingPushSettings';
import { refreshRingPushIfEnabled } from '../push/ringPush';
import SignalingKeyStatus from '../components/SignalingKeyStatus';
import SignalMeter from '../components/SignalMeter';
import MeSignalCredit from '../components/MeSignalCredit';
import MeBackupSync from '../components/MeBackupSync';
import MeProfileCard from '../components/MeProfileCard';
import RepublishReminderBanner from '../components/RepublishReminderBanner';
import AddContactSheet from '../components/AddContactSheet';
import { loadOrCreateIdentity } from '../storage/keys';
import { loadSettings, loadGreeting } from '../storage/settings';
import { addVoicemail, listVoicemails, deleteVoicemail } from '../storage/voicemail';
import { addContact, loadContacts, removeContact, toDialerContact } from '../contacts/contacts';
import { LOOKING_UP_COPY, resolveAddContact } from '../contacts/lookup';
import {
  clearRepublishSnooze,
  contactsBackupStatus,
  loadLastContactsBackup,
  loadLastPublished,
  loadProfileDraft,
  loadRepublishSnoozeUntilMs,
  profilePublishStatus,
  saveRepublishSnoozeUntilMs,
} from '../storage/profileState';
import { fetchTipHeight } from '../protocol/tipHeight';
import {
  CONFIRM_POLL_MS,
  confirmPendingPublishes,
  publishNeedsConfirmation,
} from '../phone/confirmPublish';
import {
  computeRepublishReminder,
  reminderCallBusy,
  snoozeUntilFromStatus,
} from '../phone/republishReminder';
import {
  creditNeeded,
  previewBackupFromChain,
  publishContactsBackupOnChain,
  publishProfileOnChain,
  restoreBackupFromChain,
  restoreProfileFromChain,
} from '../phone/chainPublish';
import { loadIdentityBalance } from '../phone/identityBalance';
import { addAddressFromHash } from '../routing/entryView';
import PulseIdCard from '../components/PulseIdCard';
import QrScanner from '../components/QrScanner';
import { createCallMonitor, decryptCallSignal } from '../signaling/webrtcPhone';
import { sameAddressKey } from '../signaling/addressFormat';
import { isCallBusy } from '../signaling/signalGate';
import { decideIncomingRing, ringPeerAddresses } from '../signaling/callGlare';
import { addCallRecord, updateCallOutcome, getCallHistory } from '../phone/callHistory';
import { callLog, stageLog } from '../phone/callDebugLog';
import { unlockCallAudio } from '../phone/callTones';
import CallDebugPanel from '../components/CallDebugPanel';
import { getChainParams } from '../config/chain';
import { APP_NAME } from '../config/brand';
import PulseLogo from '../components/PulseLogo';
import { getBalance } from '../signaling/chainExplorer';
import { getBalanceForKey } from '../signaling/addressBalance';
import {
  BALANCE_CHECK_TIMEOUT_MS,
  needsCalleeFundingPrompt,
  withTimeout,
} from '../phone/calleeFunding';

const TABS = [
  { id: 'contacts', label: 'Contacts', icon: FiUsers },
  { id: 'recents', label: 'Recents', icon: FiClock },
  { id: 'dial', label: 'Dial', icon: FiGrid },
  { id: 'me', label: 'Me', icon: FiUser },
];

function historyWord(status) {
  if (status === 'completed') return 'ended';
  if (status === 'no_answer') return 'no answer';
  if (status === 'ringing') return 'ringing';
  return status || 'unknown';
}

function devPreviewScreen() {
  if (process.env.NODE_ENV !== 'development' || typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('preview');
}

export default function PulseApp() {
  const chain = getChainParams();
  const [identity, setIdentity] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [tab, setTab] = useState('contacts');
  const [panel, setPanel] = useState('main');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [recentsView, setRecentsView] = useState('calls');
  const [adding, setAdding] = useState(false);
  const [removeAddr, setRemoveAddr] = useState('');
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [previewCall, setPreviewCall] = useState(null);
  const [activeCall, setActiveCall] = useState(null);
  const [incoming, setIncoming] = useState(null);
  const [balanceChecking, setBalanceChecking] = useState(null);
  const [fundingPrompt, setFundingPrompt] = useState(null);
  const [history, setHistory] = useState([]);
  const [voicemails, setVoicemails] = useState([]);
  const [profileNotice, setProfileNotice] = useState('');
  const [form, setForm] = useState({ name: '', address: '', pkx: '', pky: '' });
  const [pasteId, setPasteId] = useState('');
  const [scanning, setScanning] = useState(false);
  const [profileDraft, setProfileDraft] = useState(() => loadProfileDraft());
  const [publishedMeta, setPublishedMeta] = useState(() => loadLastPublished());
  const [backupMeta, setBackupMeta] = useState(() => loadLastContactsBackup());
  const [creditBalance, setCreditBalance] = useState(null);
  const [openTopUp, setOpenTopUp] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishNotice, setPublishNotice] = useState('');
  const [publishPreview, setPublishPreview] = useState(null);
  const [restorePreview, setRestorePreview] = useState(null);
  const [restoreNotice, setRestoreNotice] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [addLookup, setAddLookup] = useState({ lookingUp: false, error: '', preview: null });
  const [chainBackupBanner, setChainBackupBanner] = useState(null);
  const [tipHeight, setTipHeight] = useState(null);
  const [snoozeUntilMs, setSnoozeUntilMs] = useState(() => loadRepublishSnoozeUntilMs());
  const [reminderNowMs, setReminderNowMs] = useState(() => Date.now());
  const backupCheckRef = useRef(0);
  const activeCallRef = useRef(null);
  const incomingRef = useRef(null);
  const callConnectedRef = useRef(false);
  const contactsRef = useRef([]);
  const identityRef = useRef(null);
  const recentRef = useRef(new Map());
  const callRecordRef = useRef(null);
  const outgoingCheckRef = useRef(0);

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

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    const screen = devPreviewScreen();
    if (screen === 'incoming') {
      setIncoming({
        signal: { txid: 'preview' },
        callerInfo: { address: 'preview', urn: 'Ada', name: 'Ada', image: null, hasKeys: false },
      });
    }
    if (screen === 'calling' || screen === 'failed') {
      setPreviewCall(screen);
      setActiveCall({
        contact: { address: 'preview', urn: 'Ada', name: 'Ada', image: null, pkx: 'aa', pky: 'bb', hasKeys: true },
        isIncoming: false,
        incomingSignal: null,
        callType: 'audio',
        answeringMachine: null,
      });
    }
    if (screen === 'fund') {
      setFundingPrompt({
        contact: { address: 'preview', urn: 'Ada', name: 'Ada', image: null, pkx: 'aa', pky: 'bb', hasKeys: true },
        callType: 'audio',
        contactBalanceSats: 0,
        callerBalanceSats: 250000,
      });
    }
  }, []);

  const refreshLists = useCallback(() => {
    setContacts(loadContacts());
    setHistory(getCallHistory());
    setProfileDraft(loadProfileDraft());
    setPublishedMeta(loadLastPublished());
    setBackupMeta(loadLastContactsBackup());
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

  useEffect(() => {
    if (!identity?.address) return undefined;
    refreshRingPushIfEnabled(identity.address).catch(() => {});
    return undefined;
  }, [identity?.address]);

  const findContact = useCallback((addresses) => {
    const list = contactsRef.current;
    for (const addr of addresses) {
      if (!addr) continue;
      const hit = list.find((c) => c.address === addr || sameAddressKey(c.address, addr));
      if (hit) return hit;
    }
    return null;
  }, []);

  useEffect(() => {
    if (!identity) return undefined;
    const monitor = createCallMonitor(identity.address, chain.id, async (signal) => {
      if (signal.type !== 'RING') return;
      const currentCall = activeCallRef.current;
      const glareWindow = !!(currentCall && !currentCall.isIncoming && !callConnectedRef.current);
      const phase = incomingRef.current ? 'ringing' : currentCall ? 'active' : 'idle';
      if (isCallBusy(phase) && !glareWindow) {
        stageLog('MONITOR_TX', { txid: signal.txid, reason: 'busy', type: 'RING' });
        callLog('WARN', `busy — ignoring RING ${signal.txid}`);
        return;
      }
      stageLog('RING_OBSERVED', { txid: signal.txid, from: signal.from, dust: signal.dustValue });
      const me = identityRef.current;
      if (!me) return;
      const own = [me.address, me.changeAddress].filter(Boolean);
      const signalAddresses = [signal.from, ...(signal.inputAddresses || [])];
      if (signalAddresses.some((addr) => own.some((mine) => addr === mine || sameAddressKey(addr, mine)))) return;

      const now = Date.now();
      const last = recentRef.current.get(signal.from);
      if (!glareWindow && last && now - last < 10000) return;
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

      const liveCall = activeCallRef.current;
      const liveGlareWindow = !!(liveCall && !liveCall.isIncoming && !callConnectedRef.current);
      if (liveGlareWindow) {
        const decision = decideIncomingRing({
          busy: true,
          glareWindow: true,
          myAddress: me.address,
          outboundPeerAddress: liveCall.contact?.address,
          callerAddresses: ringPeerAddresses({
            callerAddress: callerAddr,
            from: signal.from,
            inputAddresses: signal.inputAddresses,
            contactAddress: callerInfo.address,
          }),
        });
        if (decision.action === 'busy') {
          stageLog('MONITOR_TX', { txid: signal.txid, reason: 'busy', type: 'RING', glare: decision.reason });
          callLog('WARN', `busy — ignoring RING ${signal.txid}`);
          return;
        }
        if (decision.action === 'glare-keep') {
          stageLog('GLARE_KEEP', { txid: signal.txid, peer: liveCall.contact?.address || null, role: decision.role });
          callLog('INFO', `GLARE — keeping outbound call, ignoring RING ${signal.txid}`);
          return;
        }
        if (decision.action === 'glare-yield') {
          stageLog('GLARE_YIELD', { txid: signal.txid, peer: callerInfo.address, role: decision.role });
          callLog('INFO', `GLARE — yielding outbound call to answer RING ${signal.txid}`);
          setActiveCall({
            ...liveCall,
            contact: {
              ...liveCall.contact,
              ...callerInfo,
              pkx: callerPKX || callerInfo.pkx || liveCall.contact?.pkx,
              pky: callerPKY || callerInfo.pky || liveCall.contact?.pky,
            },
            isIncoming: true,
            incomingSignal: signal,
            answeringMachine: null,
            glareYield: (liveCall.glareYield || 0) + 1,
          });
          return;
        }
      } else if (liveCall || incomingRef.current) {
        stageLog('MONITOR_TX', { txid: signal.txid, reason: 'busy', type: 'RING' });
        callLog('WARN', `busy — ignoring RING ${signal.txid}`);
        return;
      }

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
        } catch { /* built-in default greeting */ }
        const record = addCallRecord({
          type: 'incoming',
          contactUrn: callerInfo.urn,
          contactAddress: callerInfo.address,
          status: 'ringing',
          network: chain.id,
        });
        callRecordRef.current = record;
        callConnectedRef.current = false;
        setActiveCall({
          contact: callerInfo,
          isIncoming: true,
          incomingSignal: signal,
          callType: 'audio',
          answeringMachine: {
            greetingUrl,
            maxSeconds: settings.answering_machine_max_seconds || 15,
            liveScreening: settings.answering_machine_live_screening === true,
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

  const beginOutgoing = (contact, callType, fundRecipientSats = 0) => {
    const record = addCallRecord({
      type: 'outgoing',
      contactUrn: contact.urn || contact.name,
      contactAddress: contact.address,
      contactImage: contact.image || contact.avatar,
      status: 'ringing',
      network: chain.id,
    });
    callRecordRef.current = record;
    callConnectedRef.current = false;
    setBalanceChecking(null);
    setFundingPrompt(null);
    setActiveCall({
      contact,
      isIncoming: false,
      incomingSignal: null,
      callType,
      answeringMachine: null,
      fundRecipientSats: fundRecipientSats || 0,
    });
  };

  const cancelOutgoingCheck = () => {
    outgoingCheckRef.current += 1;
    setBalanceChecking(null);
    setFundingPrompt(null);
  };

  const startOutgoing = async (contact, callType) => {
    const token = outgoingCheckRef.current + 1;
    outgoingCheckRef.current = token;
    setFundingPrompt(null);
    setBalanceChecking({ contact, callType });

    const lookupBalance = (form) => getBalance(form, { timeout: BALANCE_CHECK_TIMEOUT_MS });

    let contactTotal = null;
    try {
      const contactBalance = await withTimeout(
        getBalanceForKey(contact.address, lookupBalance),
        BALANCE_CHECK_TIMEOUT_MS,
        'Callee balance lookup timed out',
      );
      if (contactBalance && Number.isFinite(Number(contactBalance.total))) {
        contactTotal = Number(contactBalance.total);
      }
    } catch (e) {
      callLog('WARN', `CALLEE BALANCE LOOKUP SKIPPED: ${e.message || 'failed'}`);
      contactTotal = null;
    }

    if (token !== outgoingCheckRef.current) return;
    if (incomingRef.current || activeCallRef.current) {
      setBalanceChecking(null);
      return;
    }
    if (!needsCalleeFundingPrompt(contactTotal, callType)) {
      beginOutgoing(contact, callType, 0);
      return;
    }

    let callerBalanceSats = null;
    const me = identityRef.current;
    if (me?.address) {
      try {
        const [main, change] = await withTimeout(
          Promise.all([
            getBalanceForKey(me.address, lookupBalance),
            me.changeAddress
              ? getBalanceForKey(me.changeAddress, lookupBalance)
              : Promise.resolve({ total: 0 }),
          ]),
          BALANCE_CHECK_TIMEOUT_MS,
          'Caller balance lookup timed out',
        );
        callerBalanceSats = (main?.total || 0) + (change?.total || 0);
      } catch {
        callerBalanceSats = null;
      }
    }

    if (token !== outgoingCheckRef.current) return;
    if (incomingRef.current || activeCallRef.current) {
      setBalanceChecking(null);
      return;
    }
    setBalanceChecking(null);
    setFundingPrompt({
      contact,
      callType,
      contactBalanceSats: contactTotal,
      callerBalanceSats,
    });
  };

  const endCall = (result) => {
    const duration = typeof result === 'number' ? result : (result?.duration || 0);
    const connected = !!(result && typeof result === 'object' && result.connected);
    const reason = result && typeof result === 'object' ? result.reason : '';
    if (callRecordRef.current) {
      let status = 'failed';
      if (connected && reason !== 'ice-failed') status = 'completed';
      else if (reason === 'no-answer') status = 'no_answer';
      updateCallOutcome(callRecordRef.current.id, { duration, status });
    }
    callRecordRef.current = null;
    callConnectedRef.current = false;
    setPreviewCall(null);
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
      status: 'ringing',
      network: chain.id,
    });
    callRecordRef.current = record;
    callConnectedRef.current = false;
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

  const closeAddSheet = () => {
    setAddLookup({ lookingUp: false, error: '', preview: null });
    setScanning(false);
  };

  const beginAddLookup = async (text) => {
    const raw = String(text || '').trim();
    if (!raw) return;
    setAdding(true);
    setTab('contacts');
    setScanning(false);
    setPasteId(raw);
    setAddLookup({ lookingUp: true, error: '', preview: null });
    try {
      const resolved = await resolveAddContact(raw, { contacts: contactsRef.current });
      if (!resolved.ok) {
        setAddLookup({ lookingUp: false, error: resolved.message, preview: null });
        return;
      }
      if (identity && (resolved.preview.address === identity.address || sameAddressKey(resolved.preview.address, identity.address))) {
        setAddLookup({ lookingUp: false, error: 'That ID is this device', preview: null });
        return;
      }
      setAddLookup({ lookingUp: false, error: '', preview: resolved.preview });
    } catch (err) {
      setAddLookup({ lookingUp: false, error: err.message || LOOKING_UP_COPY, preview: null });
    }
  };

  const confirmAddContact = () => {
    const preview = addLookup.preview;
    if (!preview) return;
    try {
      addContact(preview);
      setPasteId('');
      closeAddSheet();
      refreshLists();
      toast.success(`Saved ${preview.name || 'Pulse ID'}`);
    } catch (err) {
      setAddLookup({ lookingUp: false, error: err.message, preview: null });
    }
  };

  const routeToTopUp = (prompt = 'Needs Signal credit') => {
    setTab('me');
    setPanel('main');
    setOpenTopUp(true);
    toast.error(prompt);
  };

  const refreshCredit = async () => {
    if (!identity) return 0;
    try {
      const total = await loadIdentityBalance(identity);
      setCreditBalance(total);
      return total;
    } catch {
      return creditBalance;
    }
  };

  const publishProfileNow = async (draft) => {
    const balance = await refreshCredit();
    if (creditNeeded(balance)) {
      routeToTopUp();
      return false;
    }
    setPublishing(true);
    setPublishNotice('Publishing profile…');
    try {
      const result = await publishProfileOnChain({ identity, profile: draft });
      setPublishedMeta(result.meta);
      setProfileDraft(loadProfileDraft());
      setPublishNotice('Profile broadcast accepted · pending confirmation');
      toast.success('Profile published');
      return true;
    } catch (err) {
      if (err.code === 'insufficient-funds') {
        routeToTopUp();
        setPublishNotice('');
        return false;
      }
      setPublishNotice(err.message || 'Could not publish the profile');
      toast.error(err.message || 'Could not publish the profile');
      return false;
    } finally {
      setPublishing(false);
    }
  };

  const openPublishUpdates = () => {
    const profileStatus = profilePublishStatus({ draft: profileDraft, published: publishedMeta });
    const contactStatus = contactsBackupStatus({ contacts, backup: backupMeta });
    setPublishPreview({
      profile: profileStatus.kind !== 'published' && profileStatus.kind !== 'pending',
      contacts: contactStatus.kind === 'unsaved' || (contacts.length > 0 && contactStatus.kind !== 'backed-up' && contactStatus.kind !== 'pending'),
      contactCount: contacts.length,
      profileFields: profileDraft,
    });
  };

  const confirmPublishUpdates = async () => {
    if (!publishPreview) return;
    const balance = await refreshCredit();
    if (creditNeeded(balance)) {
      routeToTopUp();
      return;
    }
    setSyncBusy(true);
    setPublishNotice('Publishing updates…');
    try {
      if (publishPreview.profile) {
        await publishProfileOnChain({ identity, profile: profileDraft });
      }
      if (publishPreview.contacts) {
        await publishContactsBackupOnChain({ identity, contacts: loadContacts() });
      }
      refreshLists();
      setPublishPreview(null);
      setPublishNotice('Updates broadcast accepted · pending confirmation');
      toast.success('Updates published');
    } catch (err) {
      if (err.code === 'insufficient-funds') {
        routeToTopUp();
      } else {
        toast.error(err.message || 'Could not publish updates');
        setPublishNotice(err.message || 'Could not publish updates');
      }
    } finally {
      setSyncBusy(false);
    }
  };

  const startRestoreFromChain = async () => {
    setSyncBusy(true);
    setRestoreNotice('');
    try {
      await restoreProfileFromChain({ identity });
      const preview = await previewBackupFromChain({ identity, contacts: loadContacts() });
      setRestorePreview(preview);
      refreshLists();
    } catch (err) {
      setRestorePreview({ status: 'not_found' });
      setRestoreNotice(err.message || 'Could not scan the chain');
    } finally {
      setSyncBusy(false);
    }
  };

  const confirmRestoreFromChain = async (preview = restorePreview) => {
    setSyncBusy(true);
    try {
      const result = await restoreBackupFromChain({ identity, preview });
      refreshLists();
      setRestorePreview(null);
      setChainBackupBanner(null);
      setRestoreNotice(result.status === 'found'
        ? `Merged ${result.preview.contactCount} contacts from the encrypted backup.`
        : 'No encrypted contacts backup was found.');
    } catch (err) {
      setRestoreNotice(err.message || 'Could not restore contacts');
    } finally {
      setSyncBusy(false);
    }
  };

  const checkChainBackupAfterRestore = async (nextIdentity, previousCount) => {
    const token = backupCheckRef.current + 1;
    backupCheckRef.current = token;
    const localCount = loadContacts().length;
    if (localCount > previousCount && previousCount > 0) return;
    try {
      const preview = await previewBackupFromChain({ identity: nextIdentity, contacts: loadContacts() });
      if (token !== backupCheckRef.current) return;
      if (preview.status === 'found' && preview.contactCount > localCount) {
        setChainBackupBanner(preview);
      }
    } catch {
      /* a missing backup is not an error after a file restore */
    }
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

  const applyImportedIdentity = (next, notice) => {
    const previousCount = loadContacts().length;
    const message = notice || 'Profile loaded. Me now shows this restored Pulse ID and signal credit.';
    setIdentity(next);
    refreshLists();
    setPanel('main');
    setShowAdvanced(false);
    setTab('me');
    setProfileNotice(message);
    setChainBackupBanner(null);
    toast.success(message);
    checkChainBackupAfterRestore(next, previousCount);
  };

  useEffect(() => {
    if (!identity) return undefined;
    const openFromHash = () => {
      const address = addAddressFromHash(window.location.hash);
      if (address) beginAddLookup(address);
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, [identity]);

  useEffect(() => {
    let cancelled = false;
    const refreshTip = async () => {
      const height = await fetchTipHeight();
      if (!cancelled && height != null) setTipHeight(height);
    };
    refreshTip();
    const tipTimer = setInterval(refreshTip, 60 * 1000);
    const clockTimer = setInterval(() => setReminderNowMs(Date.now()), 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(tipTimer);
      clearInterval(clockTimer);
    };
  }, []);

  useEffect(() => {
    if (!identity) return undefined;
    let cancelled = false;
    let timer = null;
    const tick = async () => {
      const published = loadLastPublished();
      const backup = loadLastContactsBackup();
      if (!publishNeedsConfirmation(published) && !publishNeedsConfirmation(backup)) return;
      try {
        const result = await confirmPendingPublishes({ identity });
        if (!cancelled && result.changed) {
          setPublishedMeta(result.profile);
          setBackupMeta(result.backup);
          setReminderNowMs(Date.now());
        }
      } catch {
        /* stay pending until the next poll */
      }
      if (
        !cancelled
        && (publishNeedsConfirmation(loadLastPublished()) || publishNeedsConfirmation(loadLastContactsBackup()))
      ) {
        timer = setTimeout(tick, CONFIRM_POLL_MS);
      }
    };
    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [identity, publishedMeta?.txid, publishedMeta?.pending, publishedMeta?.publishedBlockHeight, backupMeta?.txid, backupMeta?.pending, backupMeta?.publishedBlockHeight]);

  const republishNow = async () => {
    const balance = await refreshCredit();
    if (creditNeeded(balance)) {
      routeToTopUp('Add Signal credit to re-publish your short Pulse ID and contact backup.');
      return false;
    }
    const published = loadLastPublished();
    const backup = loadLastContactsBackup();
    if (!published && !backup) return false;
    setSyncBusy(true);
    setPublishNotice('Re-publishing…');
    try {
      if (published) {
        await publishProfileOnChain({ identity, profile: loadProfileDraft() });
      }
      if (backup) {
        await publishContactsBackupOnChain({ identity, contacts: loadContacts() });
      }
      clearRepublishSnooze();
      setSnoozeUntilMs(0);
      refreshLists();
      setReminderNowMs(Date.now());
      setPublishNotice('Active for another 137 days');
      toast.success('Active for another 137 days');
      return true;
    } catch (err) {
      if (err.code === 'insufficient-funds') {
        routeToTopUp('Add Signal credit to re-publish your short Pulse ID and contact backup.');
        setPublishNotice('');
        return false;
      }
      setPublishNotice(err.message || 'Could not re-publish');
      toast.error(err.message || 'Could not re-publish');
      return false;
    } finally {
      setSyncBusy(false);
    }
  };

  const snoozeReminder = (status) => {
    const until = snoozeUntilFromStatus(status, Date.now());
    if (!until) return;
    saveRepublishSnoozeUntilMs(until);
    setSnoozeUntilMs(until);
    setReminderNowMs(Date.now());
  };

  const playVm = (row) => {
    if (!row.blob) return;
    const url = URL.createObjectURL(row.blob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    audio.play().catch(() => toast.error('Playback failed'));
  };

  if (!identity) {
    return (
      <div className="phone-stage">
        <div className="phone-app">
          <p className="phone-boot">Preparing this phone</p>
        </div>
      </div>
    );
  }

  const previewSpec = process.env.NODE_ENV !== 'development' ? null
    : previewCall === 'failed'
      ? { state: 'ended', reason: 'outgoing-failed', message: 'Insufficient balance: need ~1 sats, have 0 sats.' }
      : previewCall === 'calling'
        ? { state: 'waiting' }
        : null;

  const section = panel === 'settings'
    ? 'SETTINGS'
    : (TABS.find((item) => item.id === tab)?.label || 'Contacts').toUpperCase();

  const callBack = (row) => {
    const known = contacts.find((c) => c.address === row.contactAddress || sameAddressKey(c.address, row.contactAddress));
    if (!known) {
      toast.error('Save this person as a contact before calling back');
      return;
    }
    startOutgoing(toDialerContact(known), 'audio');
  };

  const showAdd = adding;
  const callBusy = reminderCallBusy({ activeCall, incoming, balanceChecking, fundingPrompt });
  const pruneReminder = computeRepublishReminder({
    published: publishedMeta,
    backup: backupMeta,
    currentTipHeight: tipHeight,
    nowMs: reminderNowMs,
    snoozeUntilMs,
    callBusy,
  });

  return (
    <div className="phone-stage">
      <div className="phone-app" data-testid="phone-app">
        {!online && <p className="phone-banner" role="status">You are offline.</p>}

        {activeCall ? (
          <div className="phone-call">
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
              fundRecipientSats={activeCall.fundRecipientSats || 0}
              glareYield={activeCall.glareYield || 0}
              onCallPhase={(phase) => {
                if (phase === 'connected') callConnectedRef.current = true;
              }}
              onEnd={endCall}
              preview={previewSpec}
            />
          </div>
        ) : incoming ? (
          <IncomingCallAlert
            caller={incoming.callerInfo}
            signal={incoming.signal}
            onAccept={acceptIncoming}
            onDecline={() => declineIncoming('declined')}
            onMissed={() => declineIncoming('missed')}
          />
        ) : balanceChecking ? (
          <CalleeBalanceCheck
            contact={balanceChecking.contact}
            onCancel={cancelOutgoingCheck}
          />
        ) : fundingPrompt ? (
          <CalleeFundPrompt
            contact={fundingPrompt.contact}
            callType={fundingPrompt.callType}
            contactBalanceSats={fundingPrompt.contactBalanceSats}
            callerBalanceSats={fundingPrompt.callerBalanceSats}
            onSendAndCall={(sats) => beginOutgoing(fundingPrompt.contact, fundingPrompt.callType, sats)}
            onCallAnyway={() => beginOutgoing(fundingPrompt.contact, fundingPrompt.callType, 0)}
            onCancel={cancelOutgoingCheck}
          />
        ) : panel === 'settings' ? (
          <>
            <header className="phone-header">
              <div>
                <div className="phone-brand-row">
                  <p className="phone-brand">PULSE</p>
                  <PulseLogo size={22} />
                </div>
                <h1 className="phone-section">{section}</h1>
              </div>
            </header>
            <main className="phone-screen">
              <button type="button" className="back-link" onClick={() => { setPanel('main'); setShowAdvanced(false); }}>
                [ BACK ]
              </button>
              <CallSettings />
              <div style={{ marginTop: 16 }}>
                <RingPushSettings address={identity.address} />
              </div>
              <div className="row-actions" style={{ marginTop: 16 }}>
                <button type="button" className="term-btn amber" onClick={() => setShowAdvanced((v) => !v)}
                  aria-expanded={showAdvanced} data-testid="open-advanced">
                  {showAdvanced ? 'Hide advanced' : 'Advanced'}
                </button>
              </div>
              <p style={{ marginTop: 16 }}>
                <a className="phone-about-link" href="#about">About Pulse Mobile</a>
              </p>
              {showAdvanced && (
                <div className="stack" style={{ marginTop: 16 }} data-testid="advanced-panel">
                  <SignalingKeyStatus
                    identity={identity}
                    onImported={(next) => applyImportedIdentity(next, 'Profile loaded. Me now shows this restored Pulse ID and signal credit.')}
                  />
                  <details className="term-fold">
                    <summary>Enter an address and key by hand</summary>
                    <form onSubmit={submitContact} className="stack" data-testid="add-contact" style={{ marginTop: 8 }}>
                      <input placeholder="Name" aria-label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                      <input placeholder="Signaling address, 1... or be1q..." aria-label="Signaling address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                      <input placeholder="Encryption PKX (hex)" aria-label="Encryption PKX" value={form.pkx} onChange={(e) => setForm({ ...form, pkx: e.target.value })} />
                      <input placeholder="Encryption PKY (hex)" aria-label="Encryption PKY" value={form.pky} onChange={(e) => setForm({ ...form, pky: e.target.value })} />
                      <button type="submit" className="term-btn">Save contact</button>
                    </form>
                  </details>
                  <CallDebugPanel />
                </div>
              )}
            </main>
          </>
        ) : (
          <>
            <header className="phone-header">
              <div>
                <div className="phone-brand-row">
                  <p className="phone-brand">PULSE</p>
                  <PulseLogo size={22} />
                </div>
                <h1 className="phone-section">{section}</h1>
              </div>
              <SignalMeter identity={identity} />
            </header>
            <RepublishReminderBanner
              reminder={pruneReminder}
              busy={syncBusy || publishing}
              onRepublish={republishNow}
              onSnooze={() => snoozeReminder(pruneReminder)}
            />
            <main className={`phone-screen${tab === 'dial' ? ' is-dial' : ''}`}>
              {tab === 'contacts' && (
                <div className="stack">
                  <p className="lede">People you can call. Your Pulse ID is on Me.</p>
                  {contactsBackupStatus({ contacts, backup: backupMeta }).unsavedCount > 0 ? (
                    <button
                      type="button"
                      className="sync-pill"
                      data-testid="contacts-unsaved-pill"
                      onClick={() => { setTab('me'); setPanel('main'); }}
                    >
                      {contactsBackupStatus({ contacts, backup: backupMeta }).unsavedCount} contacts not backed up · Sync
                    </button>
                  ) : null}
                  <div className="row-actions">
                    <button type="button" className="term-btn" onClick={() => { setAdding((v) => !v); closeAddSheet(); }} data-testid="toggle-add">
                      {showAdd ? 'Close' : 'Add'}
                    </button>
                  </div>
                  {showAdd && (
                    <div className="stack">
                      <p className="lede">Paste or scan their Pulse ID. It is how you call them, not a payment.</p>
                      <textarea
                        value={pasteId}
                        onChange={(e) => setPasteId(e.target.value)}
                        placeholder="Paste a Pulse ID, short link, or address"
                        aria-label="Paste a Pulse ID"
                        data-testid="paste-pulse-id"
                      />
                      <div className="row-actions">
                        <button type="button" onClick={() => beginAddLookup(pasteId)} className="term-btn" data-testid="lookup-pulse-id">
                          Look up
                        </button>
                        <button type="button" onClick={() => setScanning((v) => !v)} className="term-btn amber" data-testid="scan-pulse-id">
                          {scanning ? 'Close camera' : 'Scan'}
                        </button>
                      </div>
                      {scanning && (
                        <QrScanner onResult={beginAddLookup} onClose={() => setScanning(false)} />
                      )}
                      <AddContactSheet
                        lookingUp={addLookup.lookingUp}
                        error={addLookup.error}
                        preview={addLookup.preview}
                        onAdd={confirmAddContact}
                        onClose={closeAddSheet}
                      />
                    </div>
                  )}
                  {contacts.length === 0 && !showAdd && (
                    <p className="lede">No contacts yet. Add someone to call them.</p>
                  )}
                  <ul className="stack" style={{ gap: 0, listStyle: 'none', margin: 0, padding: 0 }}>
                    {contacts.map((c) => {
                      const ready = !!(c.pkx && c.pky);
                      return (
                        <li key={c.address} className="contact-row">
                          <div className="contact-main">
                            <h3>{c.emoji ? `${c.emoji} ` : ''}{c.name}{c.handle ? ` · ${c.handle}` : ''}</h3>
                            {c.note ? <p>{c.note}</p> : null}
                          </div>
                          <button type="button" className="term-btn icon-key" disabled={!ready}
                            aria-label={`Audio call ${c.name}`}
                            onClick={() => startOutgoing(toDialerContact(c), 'audio')}>
                            Call
                          </button>
                          <button type="button" className="term-btn icon-key" disabled={!ready}
                            aria-label={`Video call ${c.name}`}
                            onClick={() => startOutgoing(toDialerContact(c), 'video')}>
                            Video
                          </button>
                          {removeAddr === c.address ? (
                            <div className="stack" style={{ minWidth: 120 }}>
                              <p className="lede" style={{ wordBreak: 'break-all' }} data-testid="contact-address">{c.address}</p>
                              <button type="button" className="term-btn danger" onClick={() => { removeContact(c.address); setRemoveAddr(''); refreshLists(); }}>
                                Remove
                              </button>
                              <button type="button" className="term-btn" onClick={() => setRemoveAddr('')}>
                                Keep
                              </button>
                            </div>
                          ) : (
                            <button type="button" className="term-btn" aria-label={`Remove ${c.name}`} onClick={() => setRemoveAddr(c.address)}>
                              …
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {tab === 'recents' && (
                <div>
                  <div className="seg">
                    <button type="button" className="term-btn" aria-pressed={recentsView === 'calls'} onClick={() => setRecentsView('calls')}>Calls</button>
                    <button type="button" className="term-btn" aria-pressed={recentsView === 'mail'} onClick={() => setRecentsView('mail')}>Mail</button>
                  </div>
                  {recentsView === 'calls' ? (
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                      {history.length === 0 && <li className="lede">No calls yet.</li>}
                      {history.map((h) => (
                        <li key={h.id} className="history-row">
                          <div>
                            <div>{h.contactUrn}</div>
                            <div className="lede">{h.type} · {historyWord(h.status)} · {h.duration || 0}s</div>
                          </div>
                          <button type="button" className="term-btn icon-key" onClick={() => callBack(h)} aria-label={`Call ${h.contactUrn}`}>
                            Call
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                      <li className="lede">
                        Messages stay on this phone. A recording you make in Dial is not sent.
                        The answering machine only runs when incoming calls are off, and it records the live call here.
                      </li>
                      {voicemails.length === 0 && <li className="lede">No messages.</li>}
                      {voicemails.map((row) => (
                        <li key={row.id} className="history-row">
                          <div>
                            <div>{row.direction === 'out' ? 'Left for' : 'From'} {row.fromName || row.fromAddress}</div>
                            <div className="lede">{new Date(row.createdAt).toLocaleString()}</div>
                          </div>
                          <div className="row-actions">
                            <button type="button" className="term-btn" onClick={() => playVm(row)}>Play</button>
                            <button type="button" className="term-btn danger" onClick={() => deleteVoicemail(row.id).then(refreshLists)}>Delete</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {tab === 'dial' && (
                <PhoneDialer
                  embedded
                  isOpen={!activeCall}
                  onClose={() => setTab('contacts')}
                  contacts={contacts.map(toDialerContact)}
                  onCall={startOutgoing}
                  onSendVoicemail={onSendVoicemail}
                />
              )}

              {tab === 'me' && (
                <div className="stack" data-testid="me-tab">
                  {profileNotice ? (
                    <p className="me-notice" role="status" data-testid="profile-load-notice">{profileNotice}</p>
                  ) : null}
                  {chainBackupBanner ? (
                    <p className="me-notice" role="status" data-testid="chain-backup-banner">
                      Found an encrypted contacts backup on-chain ({chainBackupBanner.contactCount} contacts).
                      {' '}
                      <button
                        type="button"
                        className="term-btn amber"
                        data-testid="chain-backup-restore"
                        onClick={() => {
                          setRestorePreview(chainBackupBanner);
                          confirmRestoreFromChain(chainBackupBanner);
                        }}
                      >
                        Restore
                      </button>
                    </p>
                  ) : null}
                  <MeProfileCard
                    draft={profileDraft}
                    published={publishedMeta}
                    creditEmpty={creditNeeded(creditBalance)}
                    publishing={publishing}
                    publishNotice={publishNotice}
                    onDraftChange={setProfileDraft}
                    onNeedCredit={routeToTopUp}
                    onSavePublish={publishProfileNow}
                  />
                  <h2 className="phone-section" style={{ fontSize: 16 }}>Your {APP_NAME} ID</h2>
                  <PulseIdCard key={`${identity.address}-${publishedMeta?.txid || 'local'}`} identity={identity} published={publishedMeta} />
                  <MeSignalCredit
                    identity={identity}
                    openFund={openTopUp}
                    onBalance={setCreditBalance}
                  />
                  <MeBackupSync
                    contacts={contacts}
                    draft={profileDraft}
                    published={publishedMeta}
                    backupMeta={backupMeta}
                    creditEmpty={creditNeeded(creditBalance)}
                    busy={syncBusy || publishing}
                    publishPreview={publishPreview}
                    restorePreview={restorePreview}
                    restoreNotice={restoreNotice}
                    pruneReminder={pruneReminder}
                    onNeedCredit={routeToTopUp}
                    onOpenPublish={openPublishUpdates}
                    onConfirmPublish={confirmPublishUpdates}
                    onCancelPublish={() => setPublishPreview(null)}
                    onRestoreFromChain={startRestoreFromChain}
                    onConfirmRestore={confirmRestoreFromChain}
                    onCancelRestore={() => setRestorePreview(null)}
                    onImported={(next) => applyImportedIdentity(next)}
                  />
                  <button type="button" className="term-btn amber" data-testid="open-settings" onClick={() => setPanel('settings')}>
                    Settings
                  </button>
                  <a className="phone-about-link" href="#about" data-testid="about-pulse">About Pulse Mobile</a>
                </div>
              )}
            </main>
            <nav className="phone-tabs" aria-label="Phone">
              {TABS.map((item) => {
                const Icon = item.icon;
                const current = tab === item.id;
                return (
                  <button key={item.id} type="button" aria-current={current ? 'page' : undefined}
                    data-testid={`tab-${item.id}`}
                    onClick={() => setTab(item.id)}>
                    <span className="tab-icon-wrap">
                      <Icon size={18} aria-hidden="true" />
                      {item.id === 'me' && pruneReminder.showMeDot ? (
                        <span className="tab-dot" data-testid="me-reminder-dot" aria-label="Re-publish reminder" />
                      ) : null}
                    </span>
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </>
        )}
      </div>
    </div>
  );
}
