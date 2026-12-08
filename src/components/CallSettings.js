/**
 * CallSettings — local phone preferences.
 * Accept-calls and the answering machine apply on this device when a RING
 * arrives. They are not published anywhere.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { FiPhone, FiPhoneOff, FiMic, FiPlay, FiSquare, FiTrash2, FiSave } from 'react-icons/fi';
import { toast } from 'sonner';
import { loadSettings, saveSettings, saveGreeting, loadGreeting, clearGreeting, RECENT_CONFIRMED_SIGNAL_SEC } from '../storage/settings';
import { requestUserMedia, stopMediaStream, permissionMessage } from '../phone/mediaPermissions';

export default function CallSettings() {
  const [settings, setSettings] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingBlob, setRecordingBlob] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [greetingUrl, setGreetingUrl] = useState(null);
  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const audioRef = useRef(null);

  useEffect(() => {
    const data = loadSettings();
    setSettings(data);
    setStatusMessage(data.status_message || '');
    loadGreeting().then((blob) => {
      if (blob) setGreetingUrl(URL.createObjectURL(blob));
    }).catch(() => {});
  }, []);

  const persist = useCallback((overrides = {}) => {
    const next = saveSettings(overrides);
    setSettings(next);
    return next;
  }, []);

  const toggleAcceptCalls = useCallback(() => {
    setSettings((prev) => {
      const next = persist({ accept_calls: !prev.accept_calls });
      toast.success(next.accept_calls ? 'Incoming calls enabled' : 'Incoming calls blocked');
      return next;
    });
  }, [persist]);

  const toggleRecentConfirmed = useCallback(() => {
    setSettings((prev) => {
      const next = persist({ accept_recent_confirmed: !prev.accept_recent_confirmed });
      toast.success(next.accept_recent_confirmed
        ? 'Recent confirmed signals accepted'
        : 'Confirmed signals ignored');
      return next;
    });
  }, [persist]);

  const toggleAnsweringMachine = useCallback(() => {
    setSettings((prev) => {
      const next = persist({ answering_machine_enabled: !prev.answering_machine_enabled });
      toast.success(next.answering_machine_enabled ? 'Answering machine on' : 'Answering machine off');
      return next;
    });
  }, [persist]);

  const startRecording = useCallback(async () => {
    try {
      const stream = await requestUserMedia({ audio: true, video: false });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus' : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        stopMediaStream(stream);
        setRecordingBlob(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start(100);
      setIsRecording(true);
      const maxSec = settings?.answering_machine_max_seconds || 15;
      setTimeout(() => {
        if (mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
          setIsRecording(false);
        }
      }, maxSec * 1000);
    } catch (e) {
      toast.error(permissionMessage(e));
    }
  }, [settings]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  }, []);

  const playRecording = useCallback(() => {
    const blob = recordingBlob;
    const url = blob ? URL.createObjectURL(blob) : greetingUrl;
    if (!url) return;
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onended = () => { setIsPlaying(false); if (blob) URL.revokeObjectURL(url); };
    audio.play();
    setIsPlaying(true);
  }, [recordingBlob, greetingUrl]);

  const saveGreetingLocal = useCallback(async () => {
    if (!recordingBlob) return;
    try {
      await saveGreeting(recordingBlob);
      if (greetingUrl) URL.revokeObjectURL(greetingUrl);
      setGreetingUrl(URL.createObjectURL(recordingBlob));
      setRecordingBlob(null);
      setSettings(loadSettings());
      toast.success('Greeting saved on this device');
    } catch (e) {
      toast.error(e.message || 'Could not save greeting');
    }
  }, [recordingBlob, greetingUrl]);

  const discardGreeting = useCallback(async () => {
    await clearGreeting();
    if (greetingUrl) URL.revokeObjectURL(greetingUrl);
    setGreetingUrl(null);
    setRecordingBlob(null);
    setSettings(loadSettings());
  }, [greetingUrl]);

  if (!settings) return null;

  return (
    <div className="space-y-4" data-testid="call-settings-panel">
      <div className="flex items-center justify-between p-3 rounded-lg border border-green-900/20 bg-black/20">
        <div className="flex items-center gap-2">
          {settings.accept_calls
            ? <FiPhone size={14} className="text-green-500" />
            : <FiPhoneOff size={14} className="text-red-500" />}
          <div>
            <p className="text-[10px] font-mono text-green-400">INCOMING CALLS</p>
            <p className="text-[8px] font-mono text-green-700/50">
              {settings.accept_calls ? 'Accepting calls' : 'Incoming calls blocked on this device'}
            </p>
          </div>
        </div>
        <button type="button" onClick={toggleAcceptCalls}
          className={`w-12 h-6 rounded-full transition-all relative ${settings.accept_calls ? 'bg-green-800/60' : 'bg-red-900/40'}`}
          data-testid="call-toggle-accept">
          <div className={`absolute top-0.5 w-5 h-5 rounded-full transition-all ${
            settings.accept_calls ? 'left-6 bg-green-400' : 'left-0.5 bg-red-500'
          }`} />
        </button>
      </div>

      <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-amber-900/30 bg-black/20">
        <div>
          <p className="text-[10px] font-mono text-amber-300">Accept recently confirmed signals (testing)</p>
          <p className="text-[8px] font-mono text-green-700/60 mt-1">
            {settings.accept_recent_confirmed
              ? `On by default. A confirmed RING or ANSW is accepted when its block time is within ${RECENT_CONFIRMED_SIGNAL_SEC} seconds. Older signals are ignored.`
              : 'Off. Confirmed RING and ANSW transactions are ignored.'}
          </p>
          <p className="text-[8px] font-mono text-amber-500/70 mt-1">
            Measurement only, not the final design. If a signal shows up only after it confirms, the phone rings about a minute late. A ring older than about 2 minutes is already stale for a live call.
          </p>
        </div>
        <button type="button" onClick={toggleRecentConfirmed}
          aria-pressed={settings.accept_recent_confirmed}
          className={`w-12 h-6 shrink-0 rounded-full transition-all relative ${settings.accept_recent_confirmed ? 'bg-amber-800/60' : 'bg-green-950/40'}`}
          data-testid="call-toggle-recent-confirmed">
          <div className={`absolute top-0.5 w-5 h-5 rounded-full transition-all ${
            settings.accept_recent_confirmed ? 'left-6 bg-amber-400' : 'left-0.5 bg-green-700/50'
          }`} />
        </button>
      </div>

      <div className={`p-3 rounded-lg border ${
        !settings.accept_calls ? 'border-amber-900/30 bg-amber-950/10' : 'border-green-900/10 bg-black/10 opacity-50'
      }`}>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <FiMic size={14} className={settings.answering_machine_enabled && !settings.accept_calls ? 'text-amber-400' : 'text-green-700/40'} />
            <div>
              <p className="text-[10px] font-mono text-green-400">ANSWERING MACHINE</p>
              <p className="text-[8px] font-mono text-green-700/50">
                {settings.accept_calls
                  ? 'Turn off incoming calls first'
                  : settings.answering_machine_enabled
                    ? 'Auto-answers, plays your greeting, records the caller'
                    : 'Off — unanswered calls time out'}
              </p>
            </div>
          </div>
          <button type="button" onClick={toggleAnsweringMachine}
            disabled={settings.accept_calls}
            className={`w-12 h-6 rounded-full transition-all relative ${
              settings.answering_machine_enabled && !settings.accept_calls ? 'bg-amber-800/60' : 'bg-green-950/30'
            }`}
            data-testid="call-toggle-answering-machine">
            <div className={`absolute top-0.5 w-5 h-5 rounded-full transition-all ${
              settings.answering_machine_enabled && !settings.accept_calls ? 'left-6 bg-amber-400' : 'left-0.5 bg-green-700/40'
            }`} />
          </button>
        </div>

        {settings.answering_machine_enabled && !settings.accept_calls && (
          <div className="mt-3 pt-3 border-t border-amber-900/20">
            <p className="text-[9px] font-mono text-amber-500/60 mb-2">GREETING (THIS DEVICE)</p>
            <div className="flex items-center gap-2 flex-wrap">
              {isRecording ? (
                <button type="button" onClick={stopRecording}
                  className="flex items-center gap-1 px-3 py-1.5 rounded border border-red-600/40 bg-red-950/30 text-red-400 text-[9px] font-mono"
                  data-testid="call-stop-recording">
                  <FiSquare size={10} /> STOP
                </button>
              ) : (
                <button type="button" onClick={startRecording}
                  className="flex items-center gap-1 px-3 py-1.5 rounded border border-amber-600/30 bg-amber-950/20 text-amber-400 text-[9px] font-mono"
                  data-testid="call-start-recording">
                  <FiMic size={10} /> RECORD
                </button>
              )}
              {(recordingBlob || greetingUrl) && (
                <button type="button" onClick={playRecording} disabled={isPlaying}
                  className="flex items-center gap-1 px-2 py-1.5 rounded border border-green-900/30 text-green-500 text-[9px] font-mono"
                  data-testid="call-play-greeting">
                  <FiPlay size={10} /> PLAY
                </button>
              )}
              {recordingBlob && (
                <button type="button" onClick={saveGreetingLocal}
                  className="flex items-center gap-1 px-2 py-1.5 rounded border border-green-600/30 bg-green-950/20 text-green-400 text-[9px] font-mono"
                  data-testid="call-save-greeting">
                  <FiSave size={10} /> SAVE
                </button>
              )}
              {settings.has_greeting && (
                <button type="button" onClick={discardGreeting}
                  className="px-2 py-1.5 rounded text-red-600/60 hover:text-red-400"
                  data-testid="call-discard-greeting">
                  <FiTrash2 size={10} />
                </button>
              )}
            </div>
            {settings.has_greeting && !recordingBlob && (
              <p className="text-[8px] font-mono text-green-700/40 mt-2">Greeting stored locally. It is played over the call after you auto-answer.</p>
            )}
          </div>
        )}
      </div>

      <div className="p-3 rounded-lg border border-green-900/20 bg-black/20">
        <p className="text-[10px] font-mono text-green-400 mb-2">STATUS MESSAGE</p>
        <p className="text-[8px] font-mono text-green-700/50 mb-2">Kept on this device. Not published.</p>
        <div className="flex gap-2">
          <input
            type="text"
            value={statusMessage}
            onChange={(e) => setStatusMessage(e.target.value)}
            maxLength={100}
            placeholder="Away"
            className="flex-1 bg-black/30 border border-green-900/20 rounded px-2 py-1.5 text-[10px] font-mono text-green-400 placeholder-green-800/30 focus:outline-none focus:border-green-700/40"
            data-testid="call-status-message"
          />
          <button type="button" onClick={() => { persist({ status_message: statusMessage }); toast.success('Status saved'); }}
            className="px-3 py-1.5 rounded border border-green-600/30 bg-green-950/20 text-green-400 text-[9px] font-mono"
            data-testid="call-save-status">
            SAVE
          </button>
        </div>
      </div>
    </div>
  );
}
