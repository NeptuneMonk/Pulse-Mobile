import {
  getIceServers, iceConfigSummary, iceForCall, parseTurnExtra, syncRelayMode, tcpOnlyServers,
} from './ice';

const SUPTURN_TURN = [
  'turn:supturn.com:3478?transport=udp',
  'turn:supturn.com:3478?transport=tcp',
  'turn:supturn.com:443?transport=tcp',
];

function urlsOf(servers) {
  return servers.flatMap((server) => (Array.isArray(server.urls) ? server.urls : [server.urls]));
}

test('the default list is Google STUN plus the SupGalaxy relay', () => {
  const servers = getIceServers({});
  expect(urlsOf(servers)).toEqual([
    'stun:stun.l.google.com:19302',
    'stun:stun1.l.google.com:19302',
    'stun:stun2.l.google.com:19302',
    'stun:supturn.com:3478',
    ...SUPTURN_TURN,
  ]);
  const turn = servers.find((server) => Array.isArray(server.urls));
  expect(turn.username).toBe('supgalaxy');
  expect(turn.credential).toBe('supgalaxy');
  expect(turn.credentialType).toBe('password');
  expect(JSON.stringify(iceConfigSummary(servers))).not.toContain('supgalaxy');
  expect(iceConfigSummary(servers).hosts).toEqual([
    'stun:stun.l.google.com',
    'stun:stun1.l.google.com',
    'stun:stun2.l.google.com',
    'stun:supturn.com',
    'turn:supturn.com',
    'turn:supturn.com',
    'turn:supturn.com',
  ]);
});

test('an env TURN url replaces only the supturn TURN entries', () => {
  const servers = getIceServers({
    REACT_APP_TURN_URL: 'turn:example.test:3478,turns:example.test:5349',
    REACT_APP_TURN_USERNAME: 'caller',
    REACT_APP_TURN_PASSWORD: 'secret',
  });
  expect(urlsOf(servers)).toEqual([
    'stun:stun.l.google.com:19302',
    'stun:stun1.l.google.com:19302',
    'stun:stun2.l.google.com:19302',
    'stun:supturn.com:3478',
    'turn:example.test:3478',
    'turns:example.test:5349',
  ]);
  expect(servers[servers.length - 1].username).toBe('caller');
  expect(servers[servers.length - 1].credential).toBe('secret');
  expect(JSON.stringify(iceConfigSummary(servers))).not.toContain('secret');
});

test('REACT_APP_TURN_EXTRA appends another provider after supturn', () => {
  const extra = 'turn:relay.example:3478?transport=udp,turn:relay.example:443?transport=tcp|pulse|secret';
  const servers = getIceServers({ REACT_APP_TURN_EXTRA: extra });
  const urls = urlsOf(servers);
  expect(urls.slice(0, 7)).toEqual([
    'stun:stun.l.google.com:19302',
    'stun:stun1.l.google.com:19302',
    'stun:stun2.l.google.com:19302',
    'stun:supturn.com:3478',
    ...SUPTURN_TURN,
  ]);
  expect(urls.slice(7)).toEqual([
    'turn:relay.example:3478?transport=udp',
    'turn:relay.example:443?transport=tcp',
  ]);
  const added = servers[servers.length - 1];
  expect(added.username).toBe('pulse');
  expect(added.credential).toBe('secret');
  expect(JSON.stringify(iceConfigSummary(servers))).not.toContain('secret');
  expect(parseTurnExtra('')).toEqual([]);
  expect(parseTurnExtra('off')).toEqual([]);
});

test('two extra providers stay in the listed order', () => {
  const servers = parseTurnExtra('turn:a.example:3478|one|aa;turn:b.example:3478|two|bb');
  expect(servers.map((server) => server.urls)).toEqual([
    'turn:a.example:3478',
    'turn:b.example:3478',
  ]);
});

function memoryStorage(initial) {
  const data = { ...(initial || {}) };
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
    removeItem: (key) => { delete data[key]; },
  };
}

test('the default call uses every ICE server and does not force relay', () => {
  const storage = memoryStorage();
  const ice = iceForCall({}, storage);
  expect(ice.mode).toBe('auto');
  expect(ice.policy).toBeNull();
  expect(urlsOf(ice.servers)).toEqual(urlsOf(getIceServers({})));
});

test('?relay=tcp keeps only transport=tcp and sticks until ?relay=auto', () => {
  const storage = memoryStorage();
  expect(syncRelayMode('?relay=tcp', storage)).toBe('tcp');
  const extra = 'turn:66.35.106.107:3478?transport=udp,turn:66.35.106.107:3478?transport=tcp,turn:66.35.106.107:443?transport=tcp|pulse|secret';
  const ice = iceForCall({ REACT_APP_TURN_EXTRA: extra }, storage);
  expect(ice.policy).toBe('relay');
  expect(urlsOf(ice.servers)).toEqual([
    'turn:supturn.com:3478?transport=tcp',
    'turn:supturn.com:443?transport=tcp',
    'turn:66.35.106.107:3478?transport=tcp',
    'turn:66.35.106.107:443?transport=tcp',
  ]);
  expect(JSON.stringify(iceConfigSummary(ice.servers))).not.toContain('secret');
  expect(syncRelayMode('', storage)).toBe('tcp');
  expect(syncRelayMode('?relay=auto', storage)).toBe('auto');
  expect(iceForCall({}, storage).policy).toBeNull();
  expect(tcpOnlyServers([{ urls: 'stun:stun.l.google.com:19302' }])).toEqual([]);
});

test('REACT_APP_TURN_URL=off disables TURN and keeps STUN', () => {
  const servers = getIceServers({ REACT_APP_TURN_URL: 'off' });
  expect(urlsOf(servers).some((url) => url.startsWith('turn:'))).toBe(false);
  expect(urlsOf(servers)).toContain('stun:stun.l.google.com:19302');
  expect(urlsOf(servers)).toContain('stun:supturn.com:3478');
});
