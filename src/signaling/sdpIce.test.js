import { compressSDP, decompressSDP, isUselessTcpHost } from './sdpCompress';
import { candidateLineReport, iceSemantics, redactAddress, sdpSections, summarizeCandidate, summarizeIcePairs, summarizeSdp } from './sdpIce';

const CHROME_OFFER = [
  'v=0',
  'o=- 4611731404410480151 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'a=msid-semantic: WMS stream',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111',
  'c=IN IP4 0.0.0.0',
  'a=rtcp:9 IN IP4 0.0.0.0',
  'a=ice-ufrag:AbCd',
  'a=ice-pwd:abcdefghijklmnopqrstuvwx',
  'a=ice-options:trickle',
  'a=fingerprint:sha-256 AA:BB:CC:DD',
  'a=setup:actpass',
  'a=mid:0',
  'a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level',
  'a=sendrecv',
  'a=rtcp-mux',
  'a=rtpmap:111 opus/48000/2',
  'a=ssrc:1234 cname:chrome',
  'a=candidate:1001 1 UDP 2122260223 a1b2c3d4-e5f6-7890-abcd-ef1234567890.local 51234 typ host generation 0',
  'a=candidate:1002 1 UDP 2122252543 192.168.1.20 54321 typ host',
  'a=candidate:1003 1 UDP 2122262783 2001:db8:85a3::8a2e:370:7334 51235 typ host',
  'a=candidate:1004 1 UDP 1686052607 203.0.113.10 19302 typ srflx raddr 192.168.1.20 rport 54321',
  'a=candidate:1005 1 TCP 1518280447 192.168.1.20 9 typ host tcptype active',
  'a=end-of-candidates',
].join('\r\n') + '\r\n';

const ANDROID_ANSWER = [
  'v=0',
  'o=- 882211 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111',
  'c=IN IP4 0.0.0.0',
  'a=ice-ufrag:wXyZ',
  'a=ice-pwd:zyxwvutsrqponmlkjihgfedc',
  'a=fingerprint:sha-256 11:22:33:44',
  'a=setup:active',
  'a=mid:0',
  'a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level',
  'a=sendrecv',
  'a=rtcp-mux',
  'a=rtpmap:111 opus/48000/2',
  'a=candidate:3001 1 UDP 2122260223 android-host.local 40994 typ host generation 0',
  'a=candidate:3002 1 UDP 2122252543 192.168.1.42 40994 typ host',
  'a=candidate:3003 1 UDP 2122262783 fe80::1 40995 typ host',
  'a=candidate:3004 1 TCP 1518214911 192.168.1.42 9 typ host tcptype active',
  'a=end-of-candidates',
].join('\r\n') + '\r\n';

function restored(sdp) {
  return decompressSDP(compressSDP(sdp));
}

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

test('candidate field diff is empty after compression and hides raw addresses', () => {
  const withoutTcp = CHROME_OFFER.split('\r\n').filter((line) => !isUselessTcpHost(line)).join('\r\n');
  const report = candidateLineReport(withoutTcp);
  expect(report.same).toBe(true);
  expect(report.count).toBe(4);
  expect(report.lines[1].before.transport).toBe('udp');
  expect(report.lines[1].before.ip).toBe('ipv4-private 192.168.1.0/24');
  expect(report.lines[1].before.typ).toBe('host');
  expect(JSON.stringify(report)).not.toContain('192.168.1.20');
  const mismatched = candidateLineReport(CHROME_OFFER, CHROME_OFFER.replace(' UDP ', ' tcp '));
  expect(mismatched.same).toBe(false);
  expect(mismatched.lines.some((line) => line.changed.includes('transport'))).toBe(true);
});

test('compression keeps a relay candidate and its raddr and rport', () => {
  const relay = [
    'v=0',
    'o=- 1 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111',
    'c=IN IP4 0.0.0.0',
    'a=ice-ufrag:AbCd',
    'a=ice-pwd:abcdefghijklmnopqrstuvwx',
    'a=fingerprint:sha-256 AA:BB',
    'a=setup:actpass',
    'a=mid:0',
    'a=sendrecv',
    'a=rtcp-mux',
    'a=rtpmap:111 opus/48000/2',
    'a=candidate:9 1 UDP 41885439 203.0.113.50 50000 typ relay raddr 192.168.1.20 rport 54321 generation 0',
    'a=end-of-candidates',
  ].join('\r\n') + '\r\n';
  const restoredLine = iceSemantics(restored(relay)).candidates.find((line) => line.includes('typ relay'));
  expect(restoredLine).toBe('a=candidate:9 1 UDP 41885439 203.0.113.50 50000 typ relay raddr 192.168.1.20 rport 54321 generation 0');
  const report = candidateLineReport(relay);
  expect(report.same).toBe(true);
  expect(report.lines[0].before.typ).toBe('relay');
  expect(report.lines[0].before.raddr).toBe('ipv4-private 192.168.1.0/24');
  expect(report.lines[0].before.rport).toBe('54321');
  expect(report.lines[0].before.ip).toBe('ipv4-public 203.0.113.0/24');
  expect(JSON.stringify(report)).not.toContain('192.168.1.20');
  expect(JSON.stringify(report)).not.toContain('203.0.113.50');
});

test('compression keeps ICE lines inside the same media section and in the same order', () => {
  for (const sdp of [CHROME_OFFER, ANDROID_ANSWER, CHROME_OFFER.replace(/\r\n/g, '\n')]) {
    const kept = sdp.split(/\r?\n/).filter((line) => !isUselessTcpHost(line)).join('\r\n');
    const before = sdpSections(kept);
    const after = sdpSections(restored(sdp));
    expect(after).toEqual(before);
    expect(before.find((section) => section.name === 'session').candidateCount).toBe(0);
    expect(before.some((section) => section.candidatesInsideMedia)).toBe(true);
    expect(iceSemantics(restored(sdp)).candidates).toEqual(iceSemantics(kept).candidates);
  }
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
