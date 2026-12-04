/**
 * ICE servers for WebRTC.
 *
 * Google STUN (and stunprotocol.org) are always included — the same STUN
 * set the Cthulhu phone used.
 *
 * TURN is configured with:
 *   REACT_APP_TURN_URL       comma-separated TURN/TURNS urls
 *   REACT_APP_TURN_USERNAME
 *   REACT_APP_TURN_PASSWORD
 *
 * When those are unset, Pulse Mobile keeps the previous public Open Relay Project
 * endpoints so existing WebRTC behavior still has a TURN fallback.
 * Set REACT_APP_TURN_URL=off to use STUN only.
 */

const STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.stunprotocol.org:3478' },
];

const DEFAULT_TURN_URLS = [
  'turn:openrelay.metered.ca:80',
  'turn:openrelay.metered.ca:443',
  'turn:openrelay.metered.ca:443?transport=tcp',
];

export function getIceServers() {
  const servers = STUN_SERVERS.map((s) => ({ ...s }));
  const turnUrl = process.env.REACT_APP_TURN_URL || DEFAULT_TURN_URLS.join(',');
  if (!turnUrl || turnUrl === 'off') return servers;
  const urls = turnUrl.split(',').map((s) => s.trim()).filter(Boolean);
  if (!urls.length) return servers;
  servers.push({
    urls,
    username: process.env.REACT_APP_TURN_USERNAME || 'openrelayproject',
    credential: process.env.REACT_APP_TURN_PASSWORD || 'openrelayproject',
  });
  return servers;
}
