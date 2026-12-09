import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { requestUserMedia, stopMediaStream, permissionMessage } from '../phone/mediaPermissions';
import { stageLog } from '../phone/callDebugLog';
import { decodePulseId, pulseIdFailure, pulseIdFailureMessage } from '../contacts/pulseId';

const SCAN_INTERVAL_MS = 200;
const PREFIX_LEN = 12;

function scanPrefix(text) {
  return String(text).slice(0, PREFIX_LEN);
}

/**
 * BarcodeDetector when this browser can read qr_code. Otherwise null, and
 * the frame loop uses jsQR. jsQR also runs when the detector returns nothing,
 * because some builds advertise qr_code and still miss a light-on-dark code.
 */
async function openQrDetector() {
  const Detector = typeof window === 'undefined' ? undefined : window.BarcodeDetector;
  if (typeof Detector !== 'function' || typeof Detector.getSupportedFormats !== 'function') {
    return null;
  }
  try {
    const formats = await Detector.getSupportedFormats();
    if (!formats.includes('qr_code')) return null;
    return new Detector({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

function readJsQr(video, canvas, ctx) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (w < 2 || h < 2) return '';
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(video, 0, 0, w, h);
  const image = ctx.getImageData(0, 0, w, h);
  const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' });
  return code?.data || '';
}

/**
 * Live camera preview. Decode starts only after the video has a real frame
 * size, then keeps running on an interval until a Pulse ID is found or the
 * scanner closes.
 */
export default function QrScanner({ onResult, onClose }) {
  const videoRef = useRef(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const [phase, setPhase] = useState('waiting');
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let stream;
    let timer;
    let stopped = false;
    setPhase('waiting');
    setError(null);
    setNotice('');

    const finish = () => {
      stopped = true;
      clearTimeout(timer);
      stopMediaStream(stream);
    };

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
        const detector = await openQrDetector();
        if (stopped) {
          stopMediaStream(stream);
          return;
        }
        setPhase('scanning');
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        const video = videoRef.current;
        if (!video || stopped) {
          stopMediaStream(stream);
          return;
        }
        video.srcObject = stream;
        await video.play();
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        let announced = false;
        let lastText = '';

        const tick = async () => {
          if (stopped) return;
          const w = video.videoWidth;
          const h = video.videoHeight;
          if (w >= 2 && h >= 2 && ctx) {
            if (!announced) {
              announced = true;
              stageLog('QR_SCAN_START', {
                decoder: detector ? 'BarcodeDetector' : 'jsQR',
                fallback: 'jsQR',
                videoWidth: w,
                videoHeight: h,
              });
            }
            let text = '';
            let via = '';
            if (detector) {
              try {
                const codes = await detector.detect(video);
                text = codes?.[0]?.rawValue || '';
                if (text) via = 'BarcodeDetector';
              } catch {
                text = '';
              }
            }
            if (!stopped && !text) {
              text = readJsQr(video, canvas, ctx);
              if (text) via = 'jsQR';
            }
            if (!stopped && text && text !== lastText) {
              lastText = text;
              const prefix = scanPrefix(text);
              stageLog('QR_DECODED', { length: text.length, prefix, via });
              const parsed = decodePulseId(text);
              if (!parsed) {
                const reason = pulseIdFailure(text);
                stageLog('QR_PARSE_FAILED', { reason, length: text.length, prefix });
                setNotice(pulseIdFailureMessage(reason));
              } else {
                stopped = true;
                clearTimeout(timer);
                onResultRef.current(text);
                return;
              }
            }
          }
          if (!stopped) timer = setTimeout(tick, SCAN_INTERVAL_MS);
        };
        timer = setTimeout(tick, 0);
      } catch (err) {
        if (!stopped) {
          stopMediaStream(stream);
          setError(err);
          setPhase('error');
        }
      }
    })();

    return finish;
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
      <video
        ref={videoRef}
        data-testid="qr-video"
        className={`w-full max-h-64 bg-black rounded ${phase === 'scanning' ? '' : 'hidden'}`}
        playsInline
        muted
        autoPlay
      />
      {notice && (
        <p className="mt-2 text-[10px] font-mono text-amber-200" data-testid="qr-parse-error" role="status">
          {notice}
        </p>
      )}
      <button type="button" onClick={onClose}
        className="mt-2 min-h-[44px] px-3 rounded border border-green-800 text-[10px] font-mono text-green-400">
        CANCEL SCAN
      </button>
    </div>
  );
}
