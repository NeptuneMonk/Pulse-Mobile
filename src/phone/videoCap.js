import { stageLog } from './callDebugLog';

/** Outbound video ceiling. A 720p start can fill a weak cellular uplink. */
export const VIDEO_MAX_BITRATE = 400000;
export const VIDEO_MAX_FRAMERATE = 15;

export const CALL_VIDEO_CONSTRAINTS = {
  facingMode: 'user',
  width: { ideal: 640, max: 640 },
  height: { ideal: 360, max: 360 },
  frameRate: { ideal: VIDEO_MAX_FRAMERATE, max: VIDEO_MAX_FRAMERATE },
};

export function applyVideoCap(params = {}) {
  const encodings = params.encodings && params.encodings.length
    ? params.encodings.map((item) => ({ ...item }))
    : [{}];
  encodings[0].maxBitrate = VIDEO_MAX_BITRATE;
  encodings[0].maxFramerate = VIDEO_MAX_FRAMERATE;
  return {
    ...params,
    encodings,
    degradationPreference: 'balanced',
  };
}

export async function capOutboundVideo(pc) {
  const applied = [];
  for (const sender of pc.getSenders()) {
    if (!sender.track || sender.track.kind !== 'video') continue;
    try {
      const params = applyVideoCap(sender.getParameters ? sender.getParameters() : {});
      await sender.setParameters(params);
      applied.push({
        ok: true,
        maxBitrate: VIDEO_MAX_BITRATE,
        maxFramerate: VIDEO_MAX_FRAMERATE,
      });
    } catch (err) {
      applied.push({ ok: false, error: err?.message || 'setParameters failed' });
    }
  }
  if (applied.length) {
    stageLog('VIDEO_CAP', {
      tracks: applied.length,
      maxBitrate: VIDEO_MAX_BITRATE,
      maxFramerate: VIDEO_MAX_FRAMERATE,
      width: CALL_VIDEO_CONSTRAINTS.width.max,
      height: CALL_VIDEO_CONSTRAINTS.height.max,
      applied,
    });
  }
  return applied;
}
