import React, { useEffect, useRef, useState } from 'react';
import { BrowserQRCodeReader } from '@zxing/browser';
import { requestUserMedia, stopMediaStream, permissionMessage } from '../phone/mediaPermissions';

/**
 * The QR decoder starts only after requestUserMedia resolves.
 */
export default function QrScanner({ onResult, onClose }) {
  const videoRef = useRef(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const [phase, setPhase] = useState('waiting');
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stream;
    let controls;
    let stopped = false;
    setPhase('waiting');
    setError(null);

    (async () => {
      try {
        try {
          stream = await requestUserMedia({
            audio: false,
            video: true,
            facingMode: 'environment',
            onWaiting: () => { if (!stopped) setPhase('waiting'); },
          });
        } catch (err) {
          if (err.code !== 'not-found') throw err;
          stream = await requestUserMedia({
            audio: false,
            video: true,
            facingMode: 'user',
            onWaiting: () => { if (!stopped) setPhase('waiting'); },
          });
        }
        if (stopped) {
          stopMediaStream(stream);
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setPhase('scanning');
        const reader = new BrowserQRCodeReader();
        controls = await reader.decodeFromStream(stream, video, (result) => {
          if (stopped || !result) return;
          stopped = true;
          try { controls?.stop(); } catch { /* already stopped */ }
          onResultRef.current(result.getText());
        });
      } catch (err) {
        if (!stopped) {
          stopMediaStream(stream);
          setError(err);
          setPhase('error');
        }
      }
    })();

    return () => {
      stopped = true;
      try { controls?.stop(); } catch { /* ignore */ }
      stopMediaStream(stream);
    };
  }, [attempt]);

  return (
    <div className="mb-3" data-testid="qr-scanner">
      {phase === 'waiting' && (
        <p className="text-[10px] font-mono text-amber-300 animate-pulse mb-2" data-testid="qr-waiting">
          WAITING FOR CAMERA PERMISSION. The scanner has not started.
        </p>
      )}
      {phase === 'error' && (
        <div className="mb-2" data-testid="qr-perm-error">
          <p className="text-[10px] font-mono text-red-300 mb-2">{permissionMessage(error)}</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}
            className="min-h-[44px] px-3 rounded border border-amber-700/50 text-[10px] font-mono text-amber-200">
            RETRY CAMERA
          </button>
        </div>
      )}
      <video ref={videoRef} className={`w-full max-h-64 bg-black rounded ${phase === 'scanning' ? '' : 'hidden'}`} playsInline muted autoPlay />
      <button type="button" onClick={onClose}
        className="mt-2 min-h-[44px] px-3 rounded border border-green-800 text-[10px] font-mono text-green-400">
        CANCEL SCAN
      </button>
    </div>
  );
}
