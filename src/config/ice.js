/**
 * ICE servers for WebRTC.
 *
 * Google STUN is always included. The default relay is the SupGalaxy
 * supturn.com set (embiimob/SupGalaxy js/web-rtc.js getTurnCredentials),
 * which is what GitHub Pages builds use because that build sets no env vars.
 *
 * REACT_APP_TURN_URL, REACT_APP_TURN_USERNAME, and REACT_APP_TURN_PASSWORD
 * replace the supturn TURN entries. REACT_APP_TURN_URL=off disables TURN.
 * stun:supturn.com stays either way; it is a STUN server, not a relay.
 */

const GOOGLE_STUN = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

const SUPTURN_STUN = { urls: 'stun:supturn.com:3478' };

const SUPTURN_TURN_URLS = [
  'turn:supturn.com:3478?transport=udp',
  'turn:supturn.com:3478?transport=tcp',
  'turn:supturn.com:443?transport=tcp',
];

export function getIceServers(env = process.env) {
  const servers = [
    ...GOOGLE_STUN.map((server) => ({ ...server })),
    { ...SUPTURN_STUN },
  ];
  const turnUrl = env.REACT_APP_TURN_URL;
  if (turnUrl === 'off') return servers;
  if (turnUrl) {
    const urls = turnUrl.split(',').map((item) => item.trim()).filter(Boolean);
    if (!urls.length) return servers;
    const entry = { urls };
    if (env.REACT_APP_TURN_USERNAME) entry.username = env.REACT_APP_TURN_USERNAME;
    if (env.REACT_APP_TURN_PASSWORD) entry.credential = env.REACT_APP_TURN_PASSWORD;
    servers.push(entry);
    return servers;
  }
  servers.push({
    urls: SUPTURN_TURN_URLS.slice(),
    username: 'supgalaxy',
    credential: 'supgalaxy',
    credentialType: 'password',
  });
  return servers;
}

/** Hostnames for the call log. Credentials are never included. */
export function iceConfigSummary(servers = getIceServers()) {
  const hosts = [];
  for (const server of servers) {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    for (const url of urls) {
      const match = String(url).match(/^([a-z0-9]+):([^:/?#]+)/i);
      if (match) hosts.push(`${match[1].toLowerCase()}:${match[2]}`);
    }
  }
  return { hosts };
}
