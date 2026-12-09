/**
 * Camera-path check for the Pulse ID scanner.
 *
 * Renders a QR with the same QRCodeSVG props as PulseIdCard (size 168,
 * #070b07 / #f5b942, level M) of a pulse://id link from encodePulseId,
 * turns that picture into a y4m, and points headless Chromium at it with
 * --use-file-for-fake-video-capture. The running app's Scan QR control has
 * to save that contact. A second clip is only the bare address and must
 * show the visible parse error.
 *
 * Skips when Chrome or ffmpeg is missing. A missed decode exits 1.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn, execFileSync } = require('child_process');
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

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { QRCodeSVG } = require('qrcode.react');
const { encodePulseId } = require('../src/contacts/pulseId');

const ADDRESS = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const PKX = 'ab'.repeat(32);
const PKY = 'cd'.repeat(32);
const PULSE_ID = encodePulseId({ address: ADDRESS, pkx: PKX, pky: PKY });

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

function delay(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

function cardSvg(value) {
  return renderToStaticMarkup(React.createElement(QRCodeSVG, {
    value,
    size: 168,
    bgColor: '#070b07',
    fgColor: '#f5b942',
    level: 'M',
  }));
}

function writeFrame(dir, name, value) {
  const svg = cardSvg(value);
  assert(svg.includes('#070b07'));
  assert(svg.includes('#f5b942'));
  assert(svg.includes('height="168"'));
  const scaled = svg.replace('height="168"', 'height="560"').replace('width="168"', 'width="560"');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;background:#070b07;width:1280px;height:720px}
    body{display:flex;align-items:center;justify-content:center}
    .pad{background:#070b07;padding:48px}
  </style></head><body><div class="pad">${scaled}</div></body></html>`;
  const htmlPath = path.join(dir, `${name}.html`);
  const pngPath = path.join(dir, `${name}.png`);
  const y4mPath = path.join(dir, `${name}.y4m`);
  fs.writeFileSync(htmlPath, html);
  execFileSync(chromePath(), [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    '--window-size=1280,720', '--hide-scrollbars',
    `--screenshot=${pngPath}`,
    '--virtual-time-budget=2000',
    `file://${htmlPath}`,
  ], { stdio: 'ignore' });
  execFileSync('ffmpeg', [
    '-y', '-loop', '1', '-i', pngPath,
    '-t', '14', '-r', '10', '-pix_fmt', 'yuv420p', y4mPath,
  ], { stdio: 'ignore' });
  return y4mPath;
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

function startApp(port, logPath) {
  const log = fs.openSync(logPath, 'w');
  const child = spawn('npm', ['start'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, BROWSER: 'none', PORT: String(port) },
    stdio: ['ignore', log, log],
  });
  return child;
}

async function waitForApp(port) {
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 90; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return url;
    } catch {
      /* still booting */
    }
    await delay(1000);
  }
  throw new Error('dev server did not answer');
}

async function scanOnce({ y4m, appUrl, userDir }) {
  fs.rmSync(userDir, { recursive: true, force: true });
  let dbg = '';
  const chrome = spawn(chromePath(), [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-video-capture=${y4m}`,
    '--autoplay-policy=no-user-gesture-required',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDir}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  chrome.stderr.on('data', (chunk) => { dbg += chunk.toString(); });
  chrome.stdout.on('data', (chunk) => { dbg += chunk.toString(); });
  let portNum = null;
  for (let i = 0; i < 80 && !portNum; i += 1) {
    const match = dbg.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
    if (match) portNum = match[1];
    else await delay(100);
  }
  if (!portNum) {
    chrome.kill('SIGKILL');
    throw new Error(`no devtools port\n${dbg.slice(-400)}`);
  }
  const list = await fetch(`http://127.0.0.1:${portNum}/json/list`).then((res) => res.json());
  const page = list.find((target) => target.type === 'page');
  const cdp = await connectCdp(page.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.navigate', { url: appUrl });
  let clicked = false;
  let last = null;
  for (let i = 0; i < 50; i += 1) {
    await delay(300);
    last = await evaluate(cdp, `(() => {
      const btn = document.querySelector('[data-testid="scan-pulse-id"]');
      const addr = document.querySelector('[data-testid="contact-address"]');
      const err = document.querySelector('[data-testid="qr-parse-error"]');
      const perm = document.querySelector('[data-testid="qr-perm-error"]');
      const logs = JSON.parse(localStorage.getItem('pulse_call_debug_log') || '[]')
        .filter((entry) => String(entry.msg || '').startsWith('QR_'))
        .map((entry) => ({ msg: entry.msg, data: entry.data || null }));
      return {
        ready: !!btn,
        addr: addr ? addr.textContent : null,
        err: err ? err.textContent : null,
        perm: perm ? perm.textContent : null,
        logs,
      };
    })()`);
    if (!clicked && last.ready) {
      await evaluate(cdp, `document.querySelector('[data-testid="scan-pulse-id"]').click()`);
      clicked = true;
    }
    if (last.addr || (clicked && last.err)) break;
  }
  cdp.close();
  chrome.kill('SIGKILL');
  await delay(200);
  return { clicked, ...last };
}

async function main() {
  const chrome = chromePath();
  if (!chrome || !fs.existsSync('/usr/bin/ffmpeg')) {
    console.log('SKIP qr camera check: chrome or ffmpeg is missing');
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-qr-'));
  const pulseY4m = writeFrame(dir, 'pulse', PULSE_ID);
  const addressY4m = writeFrame(dir, 'address', ADDRESS);
  const port = await freePort();
  const app = startApp(port, path.join(dir, 'dev-server.log'));
  try {
    const appUrl = await waitForApp(port);
    const saved = await scanOnce({
      y4m: pulseY4m,
      appUrl,
      userDir: path.join(dir, 'chrome-pulse'),
    });
    const failed = await scanOnce({
      y4m: addressY4m,
      appUrl,
      userDir: path.join(dir, 'chrome-address'),
    });
    const decoded = (saved.logs || []).find((entry) => entry.msg === 'QR_DECODED');
    const decodedData = decoded ? JSON.parse(decoded.data) : null;
    const report = {
      pulseIdLength: PULSE_ID.length,
      pulsePrefix: PULSE_ID.slice(0, 12),
      savedAddress: saved.addr,
      savedClicked: saved.clicked,
      savedPerm: saved.perm,
      savedLogs: saved.logs,
      addressError: failed.err,
      addressLogs: failed.logs,
      decoded: decodedData,
    };
    console.log(JSON.stringify(report, null, 2));
    assert.strictEqual(saved.addr, ADDRESS, 'scanner did not fill the contact from the card QR');
    assert.ok((saved.logs || []).some((entry) => entry.msg === 'QR_SCAN_START'));
    assert.ok(decodedData, 'QR_DECODED was not logged');
    assert.strictEqual(decodedData.length, PULSE_ID.length);
    assert.strictEqual(decodedData.prefix, PULSE_ID.slice(0, 12));
    assert.ok(!decoded.data.includes(PKX), 'log included the public key');
    assert.ok(!decoded.data.includes(ADDRESS), 'log included the full address');
    assert.match(failed.err || '', /only an address/);
    assert.ok((failed.logs || []).some((entry) => entry.msg === 'QR_PARSE_FAILED' && entry.data.includes('address-only')));
    console.log('QR camera check passed');
  } finally {
    app.kill('SIGTERM');
    await delay(500);
    try { app.kill('SIGKILL'); } catch { /* already gone */ }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
