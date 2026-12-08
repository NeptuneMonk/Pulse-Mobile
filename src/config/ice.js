/**
 * ICE servers for WebRTC.
 *
 * Google STUN is always included.
 *
 * TURN is used only when the build sets:
 *   REACT_APP_TURN_URL       comma-separated TURN/TURNS urls
 *   REACT_APP_TURN_USERNAME
 *   REACT_APP_TURN_PASSWORD
 *
 * Unset, empty, or `off` means STUN only. There is no default public TURN
 * server: the previous openrelay.metered.ca endpoints no longer answer, and
 * stun.stunprotocol.org fails its host lookup.
 */

const STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export function getIceServers() {
  const servers = STUN_SERVERS.map((server) => ({ ...server }));
  const turnUrl = process.env.REACT_APP_TURN_URL;
  if (!turnUrl || turnUrl === 'off') return servers;
  const urls = turnUrl.split(',').map((item) => item.trim()).filter(Boolean);
  if (!urls.length) return servers;
  const entry = { urls };
  if (process.env.REACT_APP_TURN_USERNAME) entry.username = process.env.REACT_APP_TURN_USERNAME;
  if (process.env.REACT_APP_TURN_PASSWORD) entry.credential = process.env.REACT_APP_TURN_PASSWORD;
  servers.push(entry);
  return servers;
}
