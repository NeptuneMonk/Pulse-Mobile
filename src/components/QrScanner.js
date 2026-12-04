import React, { useEffect, useRef } from 'react';
import { BrowserQRCodeReader } from '@zxing/browser';
import { requestUserMedia, stopMediaStream, permissionHint } from '../phone/mediaPermissions';

/**
 * Scans a Pulse ID with the device camera.
 * The stream is opened only through requestUserMedia, so a native wrapper
 * can replace that one module later.
 */
export default function QrScanner({ onResult, onError, onClose }) {
  const videoRef = useRef(null);
  const onResultRef = useRef(onResult);
  const onErrorRef = useRef(onError);
  onResultRef.current = onResult;
  onErrorRef.current = onError;

  useEffect(() => {
    let stream;
    let controls;
    let stopped = false;

    const open = async (facingMode) => requestUserMedia({ video: true, facingMode });

    (async () => {
      try {
        try {
          stream = await open('environment');
        } catch (err) {
          if (err.code !== 'not-found') throw err;
          stream = await open('user');
        }
        if (stopped) {
          stopMediaStream(stream);
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const reader = new BrowserQRCodeReader();
        controls = await reader.decodeFromStream(stream, video, (result) => {
          if (stopped || !result) return;
          stopped = true;
          try { controls?.stop(); } catch { /* already stopped */ }
          onResultRef.current(result.getText());
        });
      } catch (err) {
        if (!stopped) onErrorRef.current(permissionHint(err));
      }
    })();

    return () => {
      stopped = true;
      try { controls?.stop(); } catch { /* ignore */ }
      stopMediaStream(stream);
    };
  }, []);

  return (
    <div className="mb-3" data-testid="qr-scanner">
      <video ref={videoRef} className="w-full max-h-64 bg-black rounded" playsInline muted autoPlay />
      <button type="button" onClick={onClose}
        className="mt-2 min-h-[44px] px-3 rounded border border-green-800 text-[10px] font-mono text-green-400">
        CANCEL SCAN
      </button>
    </div>
  );
}
