import { countCodecs, limitCallCodecs } from './callCodecs';
import { compressSDP, decompressSDP } from './sdpCompress';

const OFFER = [
  'v=0',
  'o=- 1 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0 1',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111 63 9 0 8 13 110',
  'c=IN IP4 0.0.0.0',
  'a=mid:0',
  'a=rtpmap:111 opus/48000/2',
  'a=fmtp:111 minptime=10;useinbandfec=1',
  'a=rtpmap:63 red/48000/2',
  'a=rtpmap:9 G722/8000',
  'a=rtpmap:0 PCMU/8000',
  'a=rtpmap:8 PCMA/8000',
  'a=rtpmap:13 CN/8000',
  'a=rtpmap:110 telephone-event/48000',
  'm=video 9 UDP/TLS/RTP/SAVPF 96 97 102 103 104 105',
  'c=IN IP4 0.0.0.0',
  'a=mid:1',
  'a=rtpmap:96 VP8/90000',
  'a=rtpmap:97 rtx/90000',
  'a=fmtp:97 apt=96',
  'a=rtpmap:102 H264/90000',
  'a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f',
  'a=rtpmap:103 rtx/90000',
  'a=fmtp:103 apt=102',
  'a=rtpmap:104 H264/90000',
  'a=fmtp:104 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=640c1f',
  'a=rtpmap:105 rtx/90000',
  'a=fmtp:105 apt=104',
].join('\r\n') + '\r\n';

test('the sent SDP keeps Opus and one constrained-baseline H.264 plus its rtx', () => {
  const limited = limitCallCodecs(OFFER);
  expect(countCodecs(limited)).toEqual({
    audio: ['opus'],
    video: ['h264'],
    audioCount: 1,
    videoCount: 1,
  });
  expect(limited).toContain('a=rtpmap:111 opus/48000/2');
  expect(limited).toContain('profile-level-id=42e01f');
  expect(limited).toContain('a=fmtp:103 apt=102');
  expect(limited).not.toContain('VP8');
  expect(limited).not.toContain('PCMU');
  expect(limited).not.toContain('telephone-event');
  expect(limited).not.toContain('profile-level-id=640c1f');
  expect(limited).toContain('m=audio 9 UDP/TLS/RTP/SAVPF 111');
  expect(limited).toContain('m=video 9 UDP/TLS/RTP/SAVPF 102 103');
});

test('compression still restores an old multi-codec payload', () => {
  const restored = decompressSDP(compressSDP(OFFER));
  expect(restored).toContain('a=rtpmap:96 VP8/90000');
  expect(restored).toContain('a=rtpmap:0 PCMU/8000');
});
