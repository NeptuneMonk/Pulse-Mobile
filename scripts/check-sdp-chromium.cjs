/**
 * Real Chromium check for compressed SDP.
 *
 * Keeps the peer connections that gathered the offer and answer, runs those
 * SDP strings through compressSDP → decompressSDP, and sets only the
 * decompressed strings as the remote descriptions. A second case records
 * getStats immediately after setRemoteDescription and again once ICE has
 * failed. Chrome 157 deletes remote-candidate and candidate-pair stats at
 * failure, which is why a log taken only then shows remoteCount 0.
 *
 * Skips with exit 0 when Chrome is not installed. A failed assertion exits 1.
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

const { compressSDP, decompressSDP } = require('../src/signaling/sdpCompress');
const { candidateLineReport } = require('../src/signaling/sdpIce');

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((item) => fs.existsSync(item)) || null;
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
        catch (error) { reject(new Error(`${method} ${url} ${res.statusCode}: ${body.slice(0, 200)}`)); }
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
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message || 'cdp error'));
      else resolve(message.result);
    }
  });
  function send(method, params = {}) {
    const id = ++next;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  return { send, close: () => ws.close() };
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    const text = result.exceptionDetails.exception?.description
      || result.exceptionDetails.text
      || 'page exception';
    throw new Error(text);
  }
  return result.result.value;
}

const HELPERS = `
globalThis.waitIce = function waitIce(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 2500);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        resolve();
      }
    });
  });
};
globalThis.counts = async function counts(pc) {
  const stats = await pc.getStats();
  let local = 0, remote = 0, pairs = 0;
  const transports = [];
  const remoteTypes = [];
  stats.forEach((stat) => {
    if (stat.type === 'local-candidate') local += 1;
    if (stat.type === 'remote-candidate') {
      remote += 1;
      remoteTypes.push((stat.candidateType || '?') + '/' + (stat.protocol || '?'));
    }
    if (stat.type === 'candidate-pair') pairs += 1;
    if (stat.type === 'transport') transports.push({ ice: stat.iceState, dtls: stat.dtlsState });
  });
  return { local, remote, pairs, remoteTypes, transports, ice: pc.iceConnectionState, conn: pc.connectionState };
};
globalThis.beginOffer = async function beginOffer() {
  const a = new RTCPeerConnection({ iceServers: [] });
  const b = new RTCPeerConnection({ iceServers: [] });
  globalThis.__pcs = { a, b };
  a.addTransceiver('audio', { direction: 'sendrecv' });
  await a.setLocalDescription(await a.createOffer());
  await globalThis.waitIce(a);
  return a.localDescription.sdp;
};
globalThis.acceptOffer = async function acceptOffer(offer) {
  const b = globalThis.__pcs.b;
  await b.setRemoteDescription({ type: 'offer', sdp: offer });
  await b.setLocalDescription(await b.createAnswer());
  await globalThis.waitIce(b);
  return b.localDescription.sdp;
};
globalThis.finishAnswer = async function finishAnswer(answer) {
  const a = globalThis.__pcs.a;
  const b = globalThis.__pcs.b;
  await a.setRemoteDescription({ type: 'answer', sdp: answer });
  let last = null;
  for (let i = 0; i < 25; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    last = { a: await globalThis.counts(a), b: await globalThis.counts(b) };
    if (last.a.conn === 'connected' || last.a.ice === 'failed') break;
  }
  a.close();
  b.close();
  return last;
};
globalThis.earlyAndFailed = async function earlyAndFailed() {
  const pc = new RTCPeerConnection({ iceServers: [] });
  pc.addTransceiver('audio', { direction: 'sendrecv' });
  await pc.setLocalDescription(await pc.createOffer());
  await globalThis.waitIce(pc);
  const local = pc.localDescription.sdp;
  const fp = (local.match(/a=fingerprint:\\S+ .*/) || [])[0];
  const answer = [
    'v=0','o=- 1 1 IN IP4 127.0.0.1','s=-','t=0 0','a=group:BUNDLE 0',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111','c=IN IP4 0.0.0.0',
    'a=ice-ufrag:answUfrag','a=ice-pwd:abcdefghijklmnopqrstuvwx',
    'a=ice-options:trickle', fp, 'a=setup:active','a=mid:0','a=sendrecv','a=rtcp-mux',
    'a=rtpmap:111 opus/48000/2',
    'a=candidate:1 1 udp 2122252543 203.0.113.10 40000 typ host generation 0 ufrag answUfrag network-id 1 network-cost 10',
    'a=candidate:2 1 udp 1686052607 203.0.113.20 19302 typ srflx raddr 203.0.113.10 rport 40000 generation 0 ufrag answUfrag',
    'a=candidate:3 1 tcp 1518280447 203.0.113.10 9 typ host tcptype active generation 0 ufrag answUfrag',
    'a=candidate:4 1 udp 2122262783 2001:db8::8 40004 typ host generation 0 ufrag answUfrag network-id 2 network-cost 10',
    'a=candidate:5 1 udp 2122194687 203.0.113.30 40005 typ host generation 0',
    'a=end-of-candidates'
  ].join('\\r\\n') + '\\r\\n';
  await pc.setRemoteDescription({ type: 'answer', sdp: answer });
  const early = await globalThis.counts(pc);
  let late = early;
  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    late = await globalThis.counts(pc);
    if (late.ice === 'failed' || late.conn === 'failed' || late.ice === 'disconnected') break;
  }
  pc.close();
  return { early, late, candidateLines: (answer.match(/a=candidate:/g) || []).length };
};
'ready';
`;

function roundTrip(sdp) {
  return decompressSDP(compressSDP(sdp));
}

(async () => {
  const bin = chromePath();
  if (!bin) {
    console.log(JSON.stringify({ result: 'skipped', reason: 'chrome not installed' }));
    return;
  }
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-chrome-'));
  const chrome = spawn(bin, [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-first-run',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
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
    try {
      target = await getJson(`http://127.0.0.1:${port}/json/new?about:blank`, 'PUT');
    } catch {
      target = await getJson(`http://127.0.0.1:${port}/json/new?about:blank`, 'GET');
    }
    cdp = await connectCdp(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await evaluate(cdp, HELPERS);
    const rawOffer = await evaluate(cdp, 'beginOffer()');
    const offerReport = candidateLineReport(rawOffer);
    const restoredOffer = roundTrip(rawOffer);
    const rawAnswer = await evaluate(cdp, `acceptOffer(${JSON.stringify(restoredOffer)})`);
    const answerReport = candidateLineReport(rawAnswer);
    const restoredAnswer = roundTrip(rawAnswer);
    const loop = await evaluate(cdp, `finishAnswer(${JSON.stringify(restoredAnswer)})`);
    const timed = await evaluate(cdp, 'earlyAndFailed()');
    const summary = {
      result: 'pass',
      browser: version.Browser,
      offerCandidatesIdentical: offerReport.same,
      answerCandidatesIdentical: answerReport.same,
      offerCandidateCount: offerReport.count,
      answerCandidateCount: answerReport.count,
      loopback: loop,
      embeddedCandidateLines: timed.candidateLines,
      statsAtSetRemote: timed.early,
      statsAtIceFailed: timed.late,
      failureClearsRemoteStats: timed.early.remote > 0 && timed.late.remote === 0 && timed.late.pairs === 0,
    };
    function onlyDropped(report) {
      return report.iceUfragSame && report.lines.every((line) => line.after == null || line.changed.length === 0);
    }
    assert.ok(onlyDropped(offerReport), 'offer candidate fields changed');
    assert.ok(onlyDropped(answerReport), 'answer candidate fields changed');
    assert.ok(offerReport.count > 0, 'chrome gathered no candidates');
    assert.strictEqual(loop.a.conn, 'connected', `decompressed loopback did not connect: ${JSON.stringify(loop)}`);
    assert.ok(loop.a.remote > 0 && loop.b.remote > 0, 'remote candidates missing while connected');
    assert.ok(loop.a.pairs > 0, 'no candidate pairs while connected');
    assert.ok(timed.early.remote >= 4, `early remote count ${timed.early.remote}`);
    assert.ok(timed.early.pairs > 0, 'no pairs immediately after setRemoteDescription');
    console.log(JSON.stringify(summary));
  } finally {
    if (cdp) {
      try { cdp.close(); } catch { /* already closed */ }
    }
    chrome.kill('SIGKILL');
    await new Promise((resolve) => setTimeout(resolve, 200));
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* profile may still be settling */ }
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
