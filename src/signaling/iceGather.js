import { stageLog } from '../phone/callDebugLog';

/** Stop waiting at this cap even if TURN has not answered. */
export const ICE_GATHER_CAP_MS = 10000;

/**
 * SDP is sent when a relay candidate arrives, when gathering completes,
 * or when the cap expires. A relay ends the wait early. Completion with
 * only host or srflx candidates also ends it, so a dead TURN server does
 * not add the full cap to every call.
 */
export function waitForIceGathering(pc, capMs = ICE_GATHER_CAP_MS) {
  const started = Date.now();
  const counts = {};
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const finish = (reason) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pc.removeEventListener('icecandidate', onCandidate);
      pc.removeEventListener('icegatheringstatechange', onState);
      const report = {
        reason,
        elapsedMs: Date.now() - started,
        counts: { ...counts },
        gathering: pc.iceGatheringState,
      };
      stageLog('ICE_GATHER_SEND', report);
      resolve(report);
    };
    const onCandidate = (event) => {
      if (!event.candidate) {
        finish('complete');
        return;
      }
      const typ = event.candidate.type || 'other';
      counts[typ] = (counts[typ] || 0) + 1;
      if (typ === 'relay') finish('relay');
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish('complete');
    };
    pc.addEventListener('icecandidate', onCandidate);
    pc.addEventListener('icegatheringstatechange', onState);
    if (pc.iceGatheringState === 'complete') {
      finish('complete');
      return;
    }
    timer = setTimeout(() => finish('cap'), capMs);
  });
}
