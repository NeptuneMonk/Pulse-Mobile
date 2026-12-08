import { iceSemantics, redactAddress, summarizeCandidate, summarizeIcePairs, summarizeSdp } from './sdpIce';

test('candidate summaries keep kind and redact the address', () => {
  expect(summarizeCandidate('a=candidate:1 1 UDP 1 a1b2c3d4-e5f6-7890-abcd-ef1234567890.local 51234 typ host')).toEqual({
    typ: 'host',
    protocol: 'udp',
    kind: 'mdns',
    addr: '*.local',
    port: '51234',
  });
  expect(summarizeCandidate('a=candidate:2 1 UDP 1 192.168.1.20 54321 typ host')).toMatchObject({
    kind: 'ipv4-private',
    addr: '192.168.1.0/24',
  });
  expect(summarizeCandidate('a=candidate:3 1 UDP 1 203.0.113.10 19302 typ srflx')).toMatchObject({
    typ: 'srflx',
    kind: 'ipv4-public',
    addr: '203.0.113.0/24',
  });
  expect(redactAddress('2001:db8:85a3::8a2e:370:7334')).toBe('2001:/masked');
});

test('ICE pair dump redacts addresses and keeps types', () => {
  const stats = new Map();
  stats.set('L', { type: 'local-candidate', id: 'L', candidateType: 'host', address: '192.168.1.20', port: 1 });
  stats.set('R', { type: 'remote-candidate', id: 'R', candidateType: 'srflx', address: '203.0.113.10', port: 2 });
  stats.set('P', {
    type: 'candidate-pair',
    id: 'P',
    state: 'failed',
    nominated: false,
    localCandidateId: 'L',
    remoteCandidateId: 'R',
    requestsSent: 4,
    responsesReceived: 0,
  });
  expect(summarizeIcePairs({ forEach: (fn) => stats.forEach(fn) })).toEqual([{
    state: 'failed',
    nominated: false,
    localType: 'host',
    localKind: 'ipv4-private',
    localAddr: '192.168.1.0/24',
    remoteType: 'srflx',
    remoteKind: 'ipv4-public',
    remoteAddr: '203.0.113.0/24',
    requestsSent: 4,
    responsesReceived: 0,
  }]);
});

test('summarizeSdp counts media lines and flags', () => {
  const summary = summarizeSdp([
    'm=audio 9 UDP/TLS/RTP/SAVPF 111',
    'a=ice-ufrag:abcd',
    'a=ice-pwd:secret',
    'a=fingerprint:sha-256 AA:BB',
    'a=setup:actpass',
    'a=candidate:1 1 UDP 1 10.0.0.2 9 typ host',
    'a=end-of-candidates',
    'm=video 9 UDP/TLS/RTP/SAVPF 96',
  ].join('\r\n'));
  expect(summary.mLineCount).toBe(2);
  expect(summary.iceUfrag).toBe(true);
  expect(summary.icePwd).toBe(true);
  expect(summary.fingerprint).toBe(true);
  expect(summary.setup).toBe('actpass');
  expect(summary.relay).toBe(0);
  const lines = iceSemantics([
    'a=candidate:1 1 UDP 1 10.0.0.2 9 typ host',
    'a=end-of-candidates',
  ].join('\n'));
  expect(lines.candidates).toHaveLength(2);
});
