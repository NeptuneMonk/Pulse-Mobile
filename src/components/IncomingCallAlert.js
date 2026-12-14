/**
 * IncomingCallAlert — Notification shown when a RING signal is detected in the mempool.
 * Shows caller info, accept/decline buttons, and the answering machine option.
 */
import React, { useState, useEffect, useRef } from 'react';
import { startRingtone, stopRingtone } from '../phone/callTones';
import { stageLog } from '../phone/callDebugLog';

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

export default function IncomingCallAlert({
  caller,        // { address, urn, image }
  signal,        // The raw RING signal from createCallMonitor
  onAccept,      // () => void
  onDecline,     // () => void
  onMissed,      // () => void — called when countdown expires (missed call)
  autoDeclineSeconds = 30,
}) {
  const [countdown, setCountdown] = useState(autoDeclineSeconds);
  const [ringing, setRinging] = useState(true);
  const answerRef = useRef(null);

  // Start ringtone on mount, stop on unmount or answer.
  // The alert stays on screen either way.
  useEffect(() => {
    let cancelled = false;
    startRingtone().then((result) => {
      if (cancelled) return;
      stageLog('RINGTONE_PLAY', result.ok
        ? { ok: true }
        : { ok: false, error: result.error || 'ringtone failed' });
    });
    return () => {
      cancelled = true;
      stopRingtone();
    };
  }, []);

  // Countdown timer
  useEffect(() => {
    const iv = setInterval(() => {
      setCountdown(c => {
        if (c <= 1) {
          clearInterval(iv);
          if (onMissed) onMissed();
          else onDecline();
          return 0;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [onDecline, onMissed]);

  // Ring animation pulse
  useEffect(() => {
    const iv = setInterval(() => setRinging(r => !r), 800);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    answerRef.current?.focus();
  }, []);

  const name = caller?.urn || caller?.name || 'Unknown caller';

  return (
    <div className="phone-incoming" data-testid="incoming-call-alert" role="dialog" aria-modal="true" aria-labelledby="incoming-call-title">
      <div className="incoming-body">
        <p id="incoming-call-title" className={`incoming-kicker ${ringing ? 'ring-pulse animate-pulse' : ''}`}>
          INCOMING CALL
        </p>
        <div className={`call-avatar ${ringing ? 'ring-pulse animate-pulse' : ''}`}>
          {resolveImageUrl(caller?.image) ? (
            <img src={resolveImageUrl(caller.image)} alt=""
              style={{ filter: 'saturate(0.3) brightness(0.8) sepia(0.2)' }}
              onError={(e) => { e.target.style.display = 'none'; }} />
          ) : (
            <span>{(name || '?')[0].toUpperCase()}</span>
          )}
        </div>
        <p className="incoming-name">{name}</p>
        <p className="lede">{countdown}s</p>
      </div>
      <div className="incoming-actions">
        <button ref={answerRef} type="button" onClick={onAccept}
          className="term-btn" data-testid="incoming-call-accept">
          Answer
        </button>
        <button type="button" onClick={onDecline}
          className="term-btn danger" data-testid="incoming-call-decline">
          Decline
        </button>
      </div>
    </div>
  );
}
