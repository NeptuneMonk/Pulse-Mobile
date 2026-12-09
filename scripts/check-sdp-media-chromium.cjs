/**
 * Headless Chromium: audio and audio+video offers go through
 * compress (with bundle/TCP trim) → decompress, then two peer connections
 * reach ICE and DTLS connected and receive media.
 *
 * Prints compressed sizes and the txBuilder fee estimate. Skips when Chrome
 * is absent. A failed connection exits 1.
 */
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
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

const { compressSDP, decompressSDP, sdpTrimReport } = require('../src/signaling/sdpCompress');
const { limitCallCodecs, countCodecs } = require('../src/signaling/callCodecs');
const { estimateCallSats } = require('../src/signaling/signalCost');
const { sdpSections } = require('../src/signaling/sdpIce');

function chromePath() {
  return [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean).find((item) => fs.existsSync(item)) || null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

function getJson(url, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch (error) { reject(new Error(body.slice(0, 180))); }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  let next = 0;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const waiter = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message || 'cdp error'));
      else waiter.resolve(message.result);
    }
  });
  return {
    send(method, params = {}) {
      const id = ++next;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    close: () => ws.close(),
  };
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'page exception');
  }
  return result.result.value;
}

const HELPERS = `
globalThis.waitIce = function waitIce(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 4000);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); }
    });
  });
};
globalThis.mediaStats = async function mediaStats(pc) {
  const stats = await pc.getStats();
  const inbound = {};
  let selected = null;
  const locals = new Map();
  const remotes = new Map();
  const pairs = new Map();
  stats.forEach((stat) => {
    if (stat.type === 'inbound-rtp' && (stat.kind === 'audio' || stat.kind === 'video')) {
      inbound[stat.kind] = { packets: stat.packetsReceived || 0, bytes: stat.bytesReceived || 0 };
    }
    if (stat.type === 'transport' && stat.selectedCandidatePairId) selected = stat.selectedCandidatePairId;
    if (stat.type === 'local-candidate') locals.set(stat.id, stat.candidateType || null);
    if (stat.type === 'remote-candidate') remotes.set(stat.id, stat.candidateType || null);
    if (stat.type === 'candidate-pair') pairs.set(stat.id, stat);
  });
  const pair = selected ? pairs.get(selected) : null;
  const tracks = pc.getReceivers().map((receiver) => receiver.track && receiver.track.kind).filter(Boolean);
  const transport = { ice: null, dtls: null };
  stats.forEach((stat) => {
    if (stat.type === 'transport') { transport.ice = stat.iceState; transport.dtls = stat.dtlsState; }
  });
  return {
    conn: pc.connectionState,
    ice: pc.iceConnectionState,
    transport,
    tracks,
    inbound,
    selected: pair ? { localType: locals.get(pair.localCandidateId) || null, remoteType: remotes.get(pair.remoteCandidateId) || null } : null,
  };
};
globalThis.begin = async function begin(video) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video });
  const a = new RTCPeerConnection({ iceServers: [] });
  const b = new RTCPeerConnection({ iceServers: [] });
  for (const track of stream.getTracks()) a.addTrack(track, stream);
  globalThis.__call = { a, b, stream };
  await a.setLocalDescription(await a.createOffer());
  await globalThis.waitIce(a);
  return a.localDescription.sdp;
};
globalThis.accept = async function accept(offer) {
  const b = globalThis.__call.b;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: true,
    video: globalThis.__call.stream.getVideoTracks().length > 0,
  });
  for (const track of stream.getTracks()) b.addTrack(track, stream);
  await b.setRemoteDescription({ type: 'offer', sdp: offer });
  await b.setLocalDescription(await b.createAnswer());
  await globalThis.waitIce(b);
  return b.localDescription.sdp;
};
globalThis.answerTo = async function answerTo(offer) {
  const pc = new RTCPeerConnection({ iceServers: [] });
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: true,
    video: globalThis.__call.stream.getVideoTracks().length > 0,
  });
  for (const track of stream.getTracks()) pc.addTrack(track, stream);
  await pc.setRemoteDescription({ type: 'offer', sdp: offer });
  await pc.setLocalDescription(await pc.createAnswer());
  await globalThis.waitIce(pc);
  const sdp = pc.localDescription.sdp;
  pc.close();
  stream.getTracks().forEach((track) => track.stop());
  return sdp;
};
globalThis.finish = async function finish(answer) {
  const { a, b } = globalThis.__call;
  await a.setRemoteDescription({ type: 'answer', sdp: answer });
  let last = null;
  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    last = { a: await globalThis.mediaStats(a), b: await globalThis.mediaStats(b) };
    const audio = (last.a.inbound.audio && last.a.inbound.audio.packets > 0)
      && (last.b.inbound.audio && last.b.inbound.audio.packets > 0);
    const needVideo = globalThis.__call.stream.getVideoTracks().length > 0;
    const video = !needVideo || (
      (last.a.inbound.video && last.a.inbound.video.packets > 0)
      && (last.b.inbound.video && last.b.inbound.video.packets > 0)
    );
    if (last.a.conn === 'connected' && last.b.conn === 'connected' && audio && video) break;
    if (last.a.conn === 'failed' || last.b.conn === 'failed') break;
  }
  a.close();
  b.close();
  globalThis.__call.stream.getTracks().forEach((track) => track.stop());
  return last;
};
'ready';
`;

function restore(sdp) {
  const body = decompressSDP(compressSDP(limitCallCodecs(sdp))).replace(/\s*$/, '');
  return `${body}\r\na=pulse-call:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef\r\n`;
}

function sizeReport(raw, kind) {
  const beforeLimit = sdpTrimReport(raw);
  const limited = limitCallCodecs(raw);
  const afterLimit = sdpTrimReport(limited);
  const sections = sdpSections(restore(raw)).filter((section) => section.name.startsWith('m='));
  return {
    rawBytes: raw.length,
    compressedBeforeCodecLimit: beforeLimit.bytesAfterTrim,
    compressedAfter: afterLimit.bytesAfterTrim,
    satsBefore: estimateCallSats('x'.repeat(beforeLimit.bytesAfterTrim), kind).need,
    satsAfter: estimateCallSats('x'.repeat(afterLimit.bytesAfterTrim), kind).need,
    codecs: countCodecs(limited),
    mLines: sections.map((section) => ({ name: section.name, candidates: section.candidateCount })),
  };
}

(async () => {
  const bin = chromePath();
  if (!bin) {
    console.log(JSON.stringify({ result: 'skipped', reason: 'chrome not installed' }));
    return;
  }
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-media-'));
  const chrome = spawn(bin, [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-first-run',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--disable-features=WebRtcHideLocalIpsWithMdns',
    'about:blank',
  ], { stdio: 'ignore' });
  let cdp;
  try {
    let version;
    for (let i = 0; i < 40; i += 1) {
      try {
        version = await getJson(`http://127.0.0.1:${port}/json/version`);
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
    if (!version) throw new Error('Chrome debugger did not open');
    let target;
    try { target = await getJson(`http://127.0.0.1:${port}/json/new?about:blank`, 'PUT'); }
    catch { target = await getJson(`http://127.0.0.1:${port}/json/new?about:blank`, 'GET'); }
    cdp = await connectCdp(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    const page = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><title>sdp</title>');
    });
    await new Promise((resolve) => page.listen(0, '127.0.0.1', resolve));
    const pagePort = page.address().port;
    try {
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${pagePort}/` });
    for (let i = 0; i < 20; i += 1) {
      const ready = await evaluate(cdp, 'document.readyState');
      if (ready === 'complete' && await evaluate(cdp, '!!navigator.mediaDevices')) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await evaluate(cdp, HELPERS);

    async function call(video) {
      const rawOffer = await evaluate(cdp, `begin(${video})`);
      const offer = restore(rawOffer);
      const rawAnswer = await evaluate(cdp, `accept(${JSON.stringify(offer)})`);
      const answer = restore(rawAnswer);
      const result = await evaluate(cdp, `finish(${JSON.stringify(answer)})`);
      const fullAnswer = await evaluate(cdp, `begin(${video}).then((offer) => answerTo(offer))`);
      return {
        offer: sizeReport(rawOffer, 'RING'),
        answerToFullOffer: sizeReport(fullAnswer, 'ANSW'),
        answerToTrimmedOffer: sizeReport(rawAnswer, 'ANSW'),
        result,
      };
    }

    const audio = await call(false);
    const both = await call(true);
    const summary = { result: 'pass', browser: version.Browser, audio, video: both };
    for (const [label, run] of [['audio', audio], ['video', both]]) {
      if (run.result.a.conn !== 'connected' || run.result.b.conn !== 'connected') {
        console.error(label, JSON.stringify(run.result));
      }
      assert.strictEqual(run.result.a.conn, 'connected', `${label} caller ${run.result.a.conn}`);
      assert.strictEqual(run.result.b.conn, 'connected', `${label} answerer ${run.result.b.conn}`);
      assert.strictEqual(run.result.a.transport.dtls, 'connected', `${label} caller dtls`);
      assert.strictEqual(run.result.b.transport.dtls, 'connected', `${label} answerer dtls`);
      assert.ok(run.result.a.inbound.audio.packets > 0, `${label} caller received no audio`);
      assert.ok(run.result.b.inbound.audio.packets > 0, `${label} answerer received no audio`);
      assert.ok(run.offer.compressedAfter <= run.offer.compressedBeforeCodecLimit);
    }
    assert.ok(both.result.a.inbound.video.packets > 0, 'caller received no video');
    assert.ok(both.result.b.inbound.video.packets > 0, 'answerer received no video');
    assert.ok(both.result.a.tracks.includes('audio') && both.result.a.tracks.includes('video'));
    assert.ok(both.offer.mLines.length >= 2, 'video offer was not bundled into two m-lines');
    assert.strictEqual(both.offer.mLines[0].candidates > 0, true);
    assert.ok(both.offer.mLines.slice(1).every((section) => section.candidates === 0));
    const preferences = await evaluate(cdp, `(async () => {
      const pc = new RTCPeerConnection({ iceServers: [] });
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      for (const track of stream.getTracks()) pc.addTrack(track, stream);
      const applied = [];
      for (const transceiver of pc.getTransceivers()) {
        const kind = transceiver.receiver.track.kind;
        const caps = RTCRtpSender.getCapabilities(kind).codecs;
        const chosen = kind === 'audio'
          ? caps.filter((codec) => codec.mimeType.toLowerCase() === 'audio/opus')
          : caps.filter((codec) => codec.mimeType.toLowerCase() === 'video/h264'
            && /profile-level-id=42e01f/i.test(codec.sdpFmtpLine || '')
            && /packetization-mode=1(?:;|$)/.test(codec.sdpFmtpLine || ''));
        const rtx = kind === 'video'
          ? caps.filter((codec) => codec.mimeType.toLowerCase() === 'video/rtx'
            && (codec.sdpFmtpLine || '').includes('apt=' + chosen[0].preferredPayloadType))
          : [];
        const list = kind === 'video' ? [chosen[0], ...rtx] : chosen;
        try {
          transceiver.setCodecPreferences(list);
          applied.push(kind + ':ok');
        } catch (err) {
          applied.push(kind + ':' + err.message);
        }
      }
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const sdp = pc.localDescription.sdp;
      pc.close();
      stream.getTracks().forEach((track) => track.stop());
      return {
        applied,
        opus: sdp.includes('opus'),
        vp8: sdp.includes('VP8'),
        pcmu: sdp.includes('PCMU'),
        baseline: sdp.includes('42e01f'),
      };
    })()`);
    summary.codecPreferences = preferences;
    assert.ok(preferences.opus && preferences.baseline, JSON.stringify(preferences));
    assert.ok(!preferences.vp8 && !preferences.pcmu, JSON.stringify(preferences));
    console.log(JSON.stringify(summary));
    } finally {
      page.close();
    }
  } finally {
    if (cdp) { try { cdp.close(); } catch { /* closed */ } }
    chrome.kill('SIGKILL');
    await new Promise((resolve) => setTimeout(resolve, 200));
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* settling */ }
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
