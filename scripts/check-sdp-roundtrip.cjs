/**
 * Round-trip Chrome/Android-style SDPs through compress → ECIES → decrypt → decompress.
 * Jest cannot load bitcoinjs-lib, and this path does not need it, but it does
 * use the same Babel hook as the hex check so the app modules load.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const babel = require('@babel/core');

const srcRoot = path.resolve(__dirname, '../src');
const compileJs = Module._extensions['.js'];
Module._extensions['.js'] = function compileSrc(module, filename) {
  if (!filename.startsWith(srcRoot)) return compileJs(module, filename);
  const source = fs.readFileSync(filename, 'utf8');
  const out = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    filename,
    sourceType: 'module',
    plugins: ['@babel/plugin-transform-modules-commonjs'],
  });
  module._compile(out.code, filename);
};

const { compressSDP, decompressSDP, isUselessTcpHost } = require('../src/signaling/sdpCompress');
const { iceSemantics, sdpSections } = require('../src/signaling/sdpIce');
const { eciesEncrypt, eciesDecrypt, publicKeyFromPrivate } = require('../src/crypto/ecies');

const OFFER = [
  'v=0',
  'o=- 4611731404410480151 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0 1',
  'a=msid-semantic: WMS stream',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111 63',
  'c=IN IP4 0.0.0.0',
  'a=rtcp:9 IN IP4 0.0.0.0',
  'a=ice-ufrag:AbCd',
  'a=ice-pwd:abcdefghijklmnopqrstuvwx',
  'a=ice-options:trickle',
  'a=fingerprint:sha-256 AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
  'a=setup:actpass',
  'a=mid:0',
  'a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level',
  'a=sendrecv',
  'a=rtcp-mux',
  'a=rtpmap:111 opus/48000/2',
  'a=fmtp:111 minptime=10;useinbandfec=1',
  'a=ssrc:1234 cname:chrome',
  'a=candidate:1001 1 UDP 2122260223 a1b2c3d4-e5f6-7890-abcd-ef1234567890.local 51234 typ host generation 0 network-cost 999',
  'a=candidate:1002 1 UDP 2122252543 192.168.1.20 54321 typ host generation 0',
  'a=candidate:1003 1 UDP 2122262783 2001:db8:85a3::8a2e:370:7334 51235 typ host',
  'a=candidate:1004 1 UDP 1686052607 203.0.113.10 19302 typ srflx raddr 192.168.1.20 rport 54321 generation 0',
  'a=candidate:1005 1 TCP 1518280447 192.168.1.20 9 typ host tcptype active',
  'a=end-of-candidates',
  'm=video 9 UDP/TLS/RTP/SAVPF 96',
  'c=IN IP4 0.0.0.0',
  'a=rtcp:9 IN IP4 0.0.0.0',
  'a=ice-ufrag:AbCd',
  'a=ice-pwd:abcdefghijklmnopqrstuvwx',
  'a=fingerprint:sha-256 AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
  'a=setup:actpass',
  'a=mid:1',
  'a=extmap:2 urn:ietf:params:rtp-hdrext:toffset',
  'a=sendrecv',
  'a=rtcp-mux',
  'a=rtpmap:96 VP8/90000',
  'a=ssrc:5678 cname:chrome',
  'a=candidate:2001 1 udp 2122260223 b2c3d4e5-f6a7-8901-bcde-f1234567890a.local 60000 typ host',
  'a=end-of-candidates',
].join('\r\n') + '\r\n';

const ANSWER = [
  'v=0',
  'o=- 882211 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111',
  'c=IN IP4 0.0.0.0',
  'a=ice-ufrag:wXyZ',
  'a=ice-pwd:zyxwvutsrqponmlkjihgfedc',
  'a=fingerprint:sha-256 11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00',
  'a=setup:active',
  'a=mid:0',
  'a=sendrecv',
  'a=rtcp-mux',
  'a=rtpmap:111 opus/48000/2',
  'a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level',
  'a=candidate:3001 1 UDP 2122260223 android-host.local 40000 typ host generation 0',
  'a=candidate:3002 1 UDP 2122252543 10.0.0.8 40001 typ host',
  'a=candidate:3003 1 UDP 1685987071 198.51.100.20 40002 typ srflx raddr 10.0.0.8 rport 40001',
  'a=candidate:3004 1 TCP 1518214911 fe80::1 9 typ host tcptype passive',
  'a=end-of-candidates',
].join('\r\n') + '\r\n';

async function roundTrip(sdp) {
  const compressed = compressSDP(sdp);
  const priv = crypto.getRandomValues(new Uint8Array(32));
  priv[0] = 0x11;
  const { publicKey } = publicKeyFromPrivate(priv);
  const encrypted = await eciesEncrypt(publicKey, new TextEncoder().encode(compressed));
  const plain = await eciesDecrypt(priv, encrypted);
  const restored = decompressSDP(new TextDecoder().decode(plain));
  return { compressed, restored, originalBytes: sdp.length, restoredBytes: restored.length };
}

function assertSameIce(label, original, restored) {
  const before = iceSemantics(original);
  const after = iceSemantics(restored);
  assert.deepStrictEqual(after.ufrag, before.ufrag, `${label} ice-ufrag`);
  assert.deepStrictEqual(after.pwd, before.pwd, `${label} ice-pwd`);
  assert.deepStrictEqual(after.fingerprint, before.fingerprint, `${label} fingerprint`);
  assert.deepStrictEqual(after.setup, before.setup, `${label} setup`);
  const kept = after.candidates.filter((line) => line.startsWith('a=candidate:'));
  for (const line of kept) assert.ok(before.candidates.includes(line), `${label} invented ${line}`);
  assert.ok(kept.some((line) => line.includes('typ srflx')), `${label} kept srflx`);
  assert.ok(kept.every((line) => !isUselessTcpHost(line)), `${label} kept a port-9 tcp host`);
  const sections = sdpSections(restored);
  const media = sections.filter((section) => section.name.startsWith('m='));
  if (media.length > 1) {
    assert.ok(media[0].candidateCount > 0, `${label} first section lost its candidates`);
    assert.strictEqual(media[1].candidateCount, 0, `${label} second bundled section still has candidates`);
  }
}

(async () => {
  const offer = await roundTrip(OFFER);
  const answer = await roundTrip(ANSWER);
  assertSameIce('offer', OFFER, offer.restored);
  assertSameIce('answer', ANSWER, answer.restored);
  assert.ok(offer.restoredBytes < offer.originalBytes, 'offer shrinks because non-ICE lines are stripped');
  let remoteCandidates = null;
  try {
    const { RTCPeerConnection } = require('werift');
    const pc = new RTCPeerConnection({ iceServers: [] });
    await pc.setRemoteDescription({ type: 'offer', sdp: offer.restored });
    remoteCandidates = (pc.remoteDescription.sdp.match(/a=candidate:/g) || []).length;
    pc.close();
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    remoteCandidates = 'skipped-no-werift';
  }
  console.log(JSON.stringify({
    remoteCandidates,
    result: 'pass',
    offer: { originalBytes: offer.originalBytes, restoredBytes: offer.restoredBytes, candidates: iceSemantics(offer.restored).candidates.length },
    answer: { originalBytes: answer.originalBytes, restoredBytes: answer.restoredBytes, candidates: iceSemantics(answer.restored).candidates.length },
  }));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
