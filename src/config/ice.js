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
 *
 * REACT_APP_TURN_EXTRA appends more providers after that list, in order.
 * One provider is urls|username|credential. Several are separated by ';'.
 * Urls inside one provider are comma-separated and share that credential.
 * Example:
 *   turn:relay.example:3478?transport=udp,turn:relay.example:3478?transport=tcp|pulse|secret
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

/** Extra TURN providers. Empty, missing, or "off" adds nothing. */
export function parseTurnExtra(value) {
  if (!value || value === 'off') return [];
  const servers = [];
  for (const part of String(value).split(';')) {
    const piece = part.trim();
    if (!piece) continue;
    const [urlList, username, credential] = piece.split('|');
    const urls = String(urlList || '').split(',').map((item) => item.trim()).filter(Boolean);
    if (!urls.length) continue;
    const entry = { urls: urls.length === 1 ? urls[0] : urls };
    if (username) entry.username = username;
    if (credential) entry.credential = credential;
    if (username || credential) entry.credentialType = 'password';
    servers.push(entry);
  }
  return servers;
}

export function getIceServers(env = process.env) {
  const servers = [
    ...GOOGLE_STUN.map((server) => ({ ...server })),
    { ...SUPTURN_STUN },
  ];
  const turnUrl = env.REACT_APP_TURN_URL;
  if (turnUrl !== 'off') {
    if (turnUrl) {
      const urls = turnUrl.split(',').map((item) => item.trim()).filter(Boolean);
      if (urls.length) {
        const entry = { urls };
        if (env.REACT_APP_TURN_USERNAME) entry.username = env.REACT_APP_TURN_USERNAME;
        if (env.REACT_APP_TURN_PASSWORD) entry.credential = env.REACT_APP_TURN_PASSWORD;
        if (entry.username || entry.credential) entry.credentialType = 'password';
        servers.push(entry);
      }
    } else {
      servers.push({
        urls: SUPTURN_TURN_URLS.slice(),
        username: 'supgalaxy',
        credential: 'supgalaxy',
        credentialType: 'password',
      });
    }
  }
  servers.push(...parseTurnExtra(env.REACT_APP_TURN_EXTRA));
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
