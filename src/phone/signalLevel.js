import { estimateCallSats } from '../signaling/signalCost';

/**
 * Stand-in sizes for the signal meter and the Advanced estimate.
 * They are not a measured offer. The call still checks the real balance
 * when it is placed.
 */
const VOICE_SDP_CHARS = 500;
const VIDEO_SDP_CHARS = 1400;

export function signalEstimates() {
  const voice = 'x'.repeat(VOICE_SDP_CHARS);
  const video = 'x'.repeat(VIDEO_SDP_CHARS);
  return {
    voice: estimateCallSats(voice, 'RING'),
    video: estimateCallSats(video, 'RING'),
    answer: estimateCallSats(voice, 'ANSW'),
  };
}

export function describeSignal(balance, error) {
  if (error || balance == null || !Number.isFinite(Number(balance))) {
    return { level: 'unknown', label: 'Signal: …', bars: 0 };
  }
  const amount = Number(balance);
  if (amount <= 0) return { level: 'empty', label: 'Signal: empty', bars: 0 };
  if (amount < signalEstimates().voice.need) return { level: 'low', label: 'Signal: low', bars: 1 };
  return { level: 'ready', label: 'Signal: ready', bars: 3 };
}
