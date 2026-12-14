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

/** Opt-in test: ?relay=tcp forces a TCP-only TURN relay. ?relay=auto clears it. */
export const RELAY_MODE_KEY = 'pulse_relay_mode';

export function relayQuery(search) {
  const value = new URLSearchParams(search || '').get('relay');
  if (value === 'tcp' || value === 'auto') return value;
  return null;
}

export function readRelayMode(storage) {
  try {
    return storage && storage.getItem(RELAY_MODE_KEY) === 'tcp' ? 'tcp' : 'auto';
  } catch {
    return 'auto';
  }
}

/** Apply the page query, then return the stored mode. Default is auto. */
export function syncRelayMode(search, storage) {
  const query = relayQuery(search);
  try {
    if (query === 'tcp') storage.setItem(RELAY_MODE_KEY, 'tcp');
    else if (query === 'auto') storage.removeItem(RELAY_MODE_KEY);
  } catch { /* private mode */ }
  return readRelayMode(storage);
}

export function isTcpTransport(url) {
  return /(?:^|[?&])transport=tcp(?:&|$)/i.test(String(url || ''));
}

/** Drop every URL that is not TURN-over-TCP. Credentials on a kept entry stay. */
export function tcpOnlyServers(servers) {
  const next = [];
  for (const server of servers || []) {
    const urls = (Array.isArray(server.urls) ? server.urls : [server.urls])
      .filter((url) => isTcpTransport(url));
    if (!urls.length) continue;
    next.push({ ...server, urls: urls.length === 1 ? urls[0] : urls });
  }
  return next;
}

/**
 * auto: the full server list and the browser's default transport policy.
 * tcp: iceTransportPolicy relay, and only transport=tcp URLs.
 */
function browserStorage() {
  if (typeof window === 'undefined') return null;
  try { return window.localStorage; } catch { return null; }
}

export function iceForCall(env = process.env, storage) {
  const store = storage === undefined ? browserStorage() : storage;
  const mode = readRelayMode(store);
  if (mode !== 'tcp') {
    return { mode: 'auto', policy: null, servers: getIceServers(env) };
  }
  return { mode: 'tcp', policy: 'relay', servers: tcpOnlyServers(getIceServers(env)) };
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
