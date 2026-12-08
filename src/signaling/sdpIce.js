/**
 * Summaries of SDP and ICE stats for the call log.
 * Full addresses are reduced to a /24 or a kind label. The kind is kept.
 */

export function addressKind(address) {
  const value = String(address || '');
  if (!value) return 'unknown';
  if (value.endsWith('.local')) return 'mdns';
  if (value.includes(':')) return 'ipv6';
  if (isPrivateV4(value)) return 'ipv4-private';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(value)) return 'ipv4-public';
  return 'unknown';
}

function isPrivateV4(address) {
  const match = address.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return false;
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/** Redact an address to its /24, or hide an mDNS name and an IPv6 address. */
export function redactAddress(address) {
  const value = String(address || '');
  if (!value) return '';
  if (value.endsWith('.local')) return '*.local';
  if (value.includes(':')) {
    const head = value.split(':').find((part) => part.length > 0) || 'ipv6';
    return `${head}:/masked`;
  }
  const match = value.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (match) return `${match[1]}.${match[2]}.${match[3]}.0/24`;
  return 'redacted';
}

export function summarizeCandidate(line) {
  const body = String(line || '').replace(/^a=candidate:/, '');
  const parts = body.split(/\s+/);
  const protocol = (parts[2] || '').toLowerCase();
  const address = parts[4] || '';
  const port = parts[5] || '';
  const typAt = parts.indexOf('typ');
  const typ = typAt >= 0 ? (parts[typAt + 1] || 'unknown') : 'unknown';
  return {
    typ,
    protocol,
    kind: addressKind(address),
    addr: redactAddress(address),
    port,
  };
}

/** Lines that must survive compression if ICE is to work. */
export function iceSemantics(sdp) {
  const lines = String(sdp || '').split(/\r?\n/).filter((line) => line.length > 0);
  const candidates = [];
  const ufrag = [];
  const pwd = [];
  const fingerprint = [];
  const setup = [];
  for (const line of lines) {
    if (line.startsWith('a=candidate:') || line === 'a=end-of-candidates') candidates.push(line);
    else if (line.startsWith('a=ice-ufrag:')) ufrag.push(line);
    else if (line.startsWith('a=ice-pwd:')) pwd.push(line);
    else if (line.startsWith('a=fingerprint:')) fingerprint.push(line);
    else if (line.startsWith('a=setup:')) setup.push(line);
  }
  return { candidates, ufrag, pwd, fingerprint, setup };
}

export function summarizeSdp(sdp) {
  const text = String(sdp || '');
  const lines = text.split(/\r?\n/).filter((line) => line.length > 0);
  const candidates = [];
  let iceUfrag = false;
  let icePwd = false;
  let fingerprint = false;
  let setup = null;
  let mLineCount = 0;
  for (const line of lines) {
    if (line.startsWith('m=')) mLineCount += 1;
    if (line.startsWith('a=ice-ufrag:')) iceUfrag = true;
    if (line.startsWith('a=ice-pwd:')) icePwd = true;
    if (line.startsWith('a=fingerprint:')) fingerprint = true;
    if (line.startsWith('a=setup:')) setup = line.slice('a=setup:'.length).trim();
    if (line.startsWith('a=candidate:')) candidates.push(summarizeCandidate(line));
    else if (line === 'a=end-of-candidates') candidates.push({ typ: 'end-of-candidates' });
  }
  const relay = candidates.filter((item) => item.typ === 'relay').length;
  return {
    bytes: text.length,
    mLineCount,
    iceUfrag,
    icePwd,
    fingerprint,
    setup,
    relay,
    candidates,
  };
}

export function summarizeIcePairs(stats) {
  const locals = new Map();
  const remotes = new Map();
  const pairs = [];
  const each = stats && typeof stats.forEach === 'function'
    ? (fn) => stats.forEach(fn)
    : null;
  if (!each) return [];
  each((stat) => {
    if (stat.type === 'local-candidate') locals.set(stat.id, stat);
    else if (stat.type === 'remote-candidate') remotes.set(stat.id, stat);
    else if (stat.type === 'candidate-pair') pairs.push(stat);
  });
  return pairs.map((pair) => {
    const local = locals.get(pair.localCandidateId) || {};
    const remote = remotes.get(pair.remoteCandidateId) || {};
    const localAddr = local.address || local.ip || '';
    const remoteAddr = remote.address || remote.ip || '';
    return {
      state: pair.state || null,
      nominated: !!pair.nominated,
      localType: local.candidateType || null,
      localKind: addressKind(localAddr),
      localAddr: redactAddress(localAddr),
      remoteType: remote.candidateType || null,
      remoteKind: addressKind(remoteAddr),
      remoteAddr: redactAddress(remoteAddr),
      requestsSent: pair.requestsSent ?? null,
      responsesReceived: pair.responsesReceived ?? null,
    };
  });
}
