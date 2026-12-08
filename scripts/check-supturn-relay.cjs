/**
 * Ask real Chromium to gather a relay candidate from supturn.com.
 * Uses iceTransportPolicy "relay" so a host or srflx candidate cannot pass
 * the check. Not used by the app. Prints the result and exits 0 either way;
 * a relay candidate is result "relay", anything else is result "no-relay".
 */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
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
        catch (error) { reject(new Error(`${method} ${url} ${res.statusCode}: ${body.slice(0, 180)}`)); }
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
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'page exception');
  }
  return result.result.value;
}

(async () => {
  const bin = chromePath();
  if (!bin) {
    console.log(JSON.stringify({ result: 'skipped', reason: 'chrome not installed' }));
    return;
  }
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-turn-'));
  const chrome = spawn(bin, [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-first-run',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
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
    const gathered = await evaluate(cdp, `new Promise((resolve) => {
      const pc = new RTCPeerConnection({
        iceTransportPolicy: 'relay',
        iceServers: [
          { urls: 'stun:supturn.com:3478' },
          {
            urls: [
              'turn:supturn.com:3478?transport=udp',
              'turn:supturn.com:3478?transport=tcp',
              'turn:supturn.com:443?transport=tcp'
            ],
            username: 'supgalaxy',
            credential: 'supgalaxy'
          }
        ]
      });
      const types = {};
      const errors = [];
      pc.addEventListener('icecandidate', (event) => {
        if (event.candidate) types[event.candidate.type] = (types[event.candidate.type] || 0) + 1;
      });
      pc.addEventListener('icecandidateerror', (event) => {
        errors.push({ errorCode: event.errorCode, url: (event.url || '').replace(/\\?.*$/, '') });
      });
      pc.createDataChannel('probe');
      pc.createOffer().then((offer) => pc.setLocalDescription(offer)).then(() => {
        const finish = () => {
          const relay = types.relay || 0;
          pc.close();
          resolve({ relay, types, errors: errors.slice(0, 8), gathering: pc.iceGatheringState });
        };
        if (pc.iceGatheringState === 'complete') return finish();
        const timer = setTimeout(finish, 20000);
        pc.addEventListener('icegatheringstatechange', () => {
          if (pc.iceGatheringState === 'complete') {
            clearTimeout(timer);
            finish();
          }
        });
      }).catch((error) => resolve({ relay: 0, error: error.message, types, errors }));
    })`);
    const result = gathered.relay > 0 ? 'relay' : 'no-relay';
    console.log(JSON.stringify({ result, browser: version.Browser, ...gathered }));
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
