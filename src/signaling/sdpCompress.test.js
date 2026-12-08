import { compressPrepared, compressSDP, decompressSDP, sdpTrimReport } from './sdpCompress';
import { iceSemantics, sdpSections } from './sdpIce';

function sdp(lines) {
  return lines.join('\r\n') + '\r\n';
}

const VIDEO = sdp([
  'v=0',
  'o=- 1 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0 1',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111',
  'c=IN IP4 0.0.0.0',
  'a=ice-ufrag:audioU',
  'a=ice-pwd:abcdefghijklmnopqrstuvwx',
  'a=fingerprint:sha-256 AA:BB',
  'a=setup:actpass',
  'a=mid:0',
  'a=sendrecv',
  'a=rtcp-mux',
  'a=rtpmap:111 opus/48000/2',
  'a=candidate:1 1 udp 2122252543 192.168.1.20 54321 typ host',
  'a=candidate:2 1 udp 1686052607 203.0.113.10 19302 typ srflx raddr 192.168.1.20 rport 54321',
  'a=candidate:3 1 TCP 1518280447 192.168.1.20 9 typ host tcptype active',
  'a=end-of-candidates',
  'm=video 9 UDP/TLS/RTP/SAVPF 96',
  'c=IN IP4 0.0.0.0',
  'a=ice-ufrag:videoU',
  'a=ice-pwd:abcdefghijklmnopqrstuvwx',
  'a=fingerprint:sha-256 CC:DD',
  'a=setup:actpass',
  'a=mid:1',
  'a=sendrecv',
  'a=rtcp-mux',
  'a=rtpmap:96 VP8/90000',
  'a=candidate:1 1 udp 2122252543 192.168.1.20 54321 typ host',
  'a=candidate:2 1 udp 1686052607 203.0.113.10 19302 typ srflx raddr 192.168.1.20 rport 54321',
  'a=candidate:3 1 TCP 1518280447 192.168.1.20 9 typ host tcptype active',
  'a=end-of-candidates',
]);

test('bundle trim keeps candidates only on the first m-section and keeps each section ice lines', () => {
  const restored = decompressSDP(compressSDP(VIDEO));
  const sections = sdpSections(restored);
  const audio = sections.find((section) => section.name === 'm=audio');
  const video = sections.find((section) => section.name === 'm=video');
  expect(audio.candidateCount).toBe(2);
  expect(audio.endOfCandidates).toBe(true);
  expect(video.candidateCount).toBe(0);
  expect(video.endOfCandidates).toBe(false);
  expect(video.order).toEqual(expect.arrayContaining([
    'm=', 'c=', 'a=ice-ufrag', 'a=ice-pwd', 'a=fingerprint', 'a=setup:actpass', 'a=mid',
  ]));
  const semantics = iceSemantics(restored);
  expect(semantics.ufrag).toEqual(['a=ice-ufrag:audioU', 'a=ice-ufrag:videoU']);
  expect(semantics.pwd).toHaveLength(2);
  expect(semantics.fingerprint).toEqual(['a=fingerprint:sha-256 AA:BB', 'a=fingerprint:sha-256 CC:DD']);
  expect(semantics.setup).toEqual(['a=setup:actpass', 'a=setup:actpass']);
  expect(semantics.candidates.some((line) => line.includes('TCP') || line.includes(' tcp '))).toBe(false);
  expect(semantics.candidates.filter((line) => line.startsWith('a=candidate:'))).toHaveLength(2);
});

test('an older compressed payload still restores candidates on every m-section', () => {
  const oldCompressed = compressPrepared(VIDEO, false).sdp;
  const restored = decompressSDP(oldCompressed);
  const sections = sdpSections(restored);
  expect(sections.find((section) => section.name === 'm=audio').candidateCount).toBe(3);
  expect(sections.find((section) => section.name === 'm=video').candidateCount).toBe(3);
});

test('trim report counts dropped candidate lines on the compressed payload', () => {
  const report = sdpTrimReport(VIDEO);
  expect(report.bytesAfterTrim).toBeLessThan(report.bytesBeforeTrim);
  expect(report.droppedCandidates).toBe(4);
});
