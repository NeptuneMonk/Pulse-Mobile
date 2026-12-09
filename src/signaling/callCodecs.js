/**
 * Keep one video codec and Opus on the SDP that is sent.
 *
 * H.264 constrained baseline (profile-level-id 42e01f, packetization-mode 1)
 * is the profile Chrome Android and iOS Safari both decode in hardware.
 * VP8 is not available on older Safari. The matching rtx payload is kept.
 * Audio keeps Opus only. Comfort noise, telephone-event, and the G.711/G.722
 * fallbacks are not used by this phone.
 *
 * setCodecPreferences is tried first. limitCallCodecs is the fallback and is
 * also applied to the SDP string so a browser that ignores preferences still
 * sends the short list. decompressSDP does not call this, so an old RING
 * still restores.
 */
import { stageLog } from '../phone/callDebugLog';

const BASELINE = /profile-level-id=42e01f/i;

export function countCodecs(sdp) {
  const lines = String(sdp || '').split(/\r?\n/);
  let section = '';
  const audio = [];
  const video = [];
  for (const line of lines) {
    if (line.startsWith('m=audio')) section = 'audio';
    else if (line.startsWith('m=video')) section = 'video';
    else if (line.startsWith('m=')) section = '';
    const match = line.match(/^a=rtpmap:\d+\s+([^/\s]+)/i);
    if (!match) continue;
    const name = match[1].toLowerCase();
    if (name === 'rtx') continue;
    if (section === 'audio') audio.push(name);
    if (section === 'video') video.push(name);
  }
  return { audio, video, audioCount: audio.length, videoCount: video.length };
}

function isBaselineH264(fmtp) {
  const text = fmtp || '';
  return BASELINE.test(text) && /packetization-mode=1(?:;|$)/.test(text);
}

function aptOf(fmtp) {
  const match = String(fmtp || '').match(/(?:^|;)apt=(\d+)(?:;|$)/);
  return match ? match[1] : '';
}

function payloadType(line) {
  const match = line.match(/^a=(?:rtpmap|fmtp|rtcp-fb):(\d+)/i);
  return match ? match[1] : '';
}

function sectionKind(lines) {
  const media = lines.find((line) => line.startsWith('m=')) || '';
  if (media.startsWith('m=audio')) return 'audio';
  if (media.startsWith('m=video')) return 'video';
  return '';
}

function mapsFor(lines) {
  const rtpmap = new Map();
  const fmtp = new Map();
  for (const line of lines) {
    const map = line.match(/^a=rtpmap:(\d+)\s+(\S+)/i);
    if (map) rtpmap.set(map[1], map[2].toLowerCase());
    const format = line.match(/^a=fmtp:(\d+)\s+(.+)/i);
    if (format) fmtp.set(format[1], format[2]);
  }
  return { rtpmap, fmtp };
}

function keptPayloads(kind, rtpmap, fmtp) {
  if (kind === 'audio') {
    const opus = [...rtpmap.entries()].filter(([, codec]) => codec.startsWith('opus/')).map(([pt]) => pt);
    return opus.slice(0, 1);
  }
  if (kind === 'video') {
    const primary = [...rtpmap.entries()].find(([pt, codec]) => codec.startsWith('h264/') && isBaselineH264(fmtp.get(pt)));
    if (!primary) return [];
    const kept = [primary[0]];
    for (const [pt, codec] of rtpmap.entries()) {
      if (codec.startsWith('rtx/') && aptOf(fmtp.get(pt)) === primary[0]) kept.push(pt);
    }
    return kept;
  }
  return [];
}

function limitSection(lines) {
  const kind = sectionKind(lines);
  if (!kind) return lines;
  const { rtpmap, fmtp } = mapsFor(lines);
  const kept = keptPayloads(kind, rtpmap, fmtp);
  if (!kept.length) return lines;
  const keep = new Set(kept);
  const out = [];
  for (const line of lines) {
    if (line.startsWith('m=')) {
      const parts = line.split(' ');
      out.push([...parts.slice(0, 3), ...kept].join(' '));
      continue;
    }
    const pt = payloadType(line);
    if (pt && !keep.has(pt)) continue;
    out.push(line);
  }
  return out;
}

/** Drop every codec line except Opus and one constrained-baseline H.264 plus its rtx. */
export function limitCallCodecs(sdp) {
  const lines = String(sdp || '').split(/\r?\n/);
  const ending = lines.length && lines[lines.length - 1] === '' ? '\r\n' : '';
  const body = lines.filter((line) => line.length > 0);
  const sections = [{ lines: [] }];
  for (const line of body) {
    if (line.startsWith('m=')) sections.push({ lines: [line] });
    else sections[sections.length - 1].lines.push(line);
  }
  const kept = sections.flatMap((section) => limitSection(section.lines));
  const joined = kept.join('\r\n');
  return ending || String(sdp).includes('\r\n') ? `${joined}\r\n` : joined;
}

function preferredFromCapabilities(kind, codecs) {
  if (kind === 'audio') {
    return codecs.filter((codec) => String(codec.mimeType || '').toLowerCase() === 'audio/opus');
  }
  const primary = codecs.find((codec) => String(codec.mimeType || '').toLowerCase() === 'video/h264' && isBaselineH264(codec.sdpFmtpLine));
  if (!primary) return [];
  const rtx = codecs.filter((codec) => String(codec.mimeType || '').toLowerCase() === 'video/rtx'
    && aptOf(codec.sdpFmtpLine) === String(primary.preferredPayloadType));
  return [primary, ...rtx];
}

/** Ask the browser to offer only Opus and baseline H.264. Failures leave munging to do the cut. */
export function preferCallCodecs(pc) {
  const transceiverList = typeof pc?.getTransceivers === 'function' ? pc.getTransceivers() : [];
  let applied = 0;
  let skipped = 0;
  for (const transceiver of transceiverList) {
    const kind = transceiver.receiver?.track?.kind || transceiver.sender?.track?.kind;
    if (kind !== 'audio' && kind !== 'video') continue;
    if (typeof transceiver.setCodecPreferences !== 'function' || typeof RTCRtpSender === 'undefined' || !RTCRtpSender.getCapabilities) {
      skipped += 1;
      continue;
    }
    const caps = RTCRtpSender.getCapabilities(kind);
    const preferred = preferredFromCapabilities(kind, caps?.codecs || []);
    if (!preferred.length) {
      skipped += 1;
      continue;
    }
    try {
      transceiver.setCodecPreferences(preferred);
      applied += 1;
    } catch (err) {
      skipped += 1;
      stageLog('CODEC_LIMIT', { ok: false, kind, error: err?.message || 'setCodecPreferences failed' });
    }
  }
  const method = applied > 0 ? 'setCodecPreferences' : 'sdp-munge';
  stageLog('CODEC_LIMIT', { ok: true, method, applied, skipped });
  return { method, applied, skipped };
}
