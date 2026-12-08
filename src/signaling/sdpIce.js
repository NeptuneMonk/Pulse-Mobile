/**
 * Summaries of SDP and ICE stats for the call log.
 * Full addresses are reduced to a /24 or a kind label. The kind is kept.
 */
import { compressSDP, decompressSDP } from './sdpCompress';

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
const CANDIDATE_FIELDS = [
  'foundation', 'component', 'transport', 'priority', 'ip', 'port', 'typ',
  'raddr', 'rport', 'tcptype', 'generation', 'ufrag', 'network-id', 'network-cost',
];

/** Split one a=candidate line into its SDP fields. Addresses are not redacted. */
export function parseCandidateFields(line) {
  const body = String(line || '').replace(/^a=/, '').replace(/^candidate:/, '');
  const parts = body.split(/\s+/).filter((part) => part.length > 0);
  const fields = {
    foundation: parts[0] || '',
    component: parts[1] || '',
    transport: (parts[2] || '').toLowerCase(),
    priority: parts[3] || '',
    ip: parts[4] || '',
    port: parts[5] || '',
    typ: '',
    raddr: '',
    rport: '',
    tcptype: '',
    generation: '',
    ufrag: '',
    'network-id': '',
    'network-cost': '',
  };
  for (let i = 6; i < parts.length; i += 1) {
    const key = parts[i];
    const value = parts[i + 1] || '';
    if (key === 'typ') fields.typ = value;
    else if (key === 'raddr') fields.raddr = value;
    else if (key === 'rport') fields.rport = value;
    else if (key === 'tcptype') fields.tcptype = value;
    else if (key === 'generation') fields.generation = value;
    else if (key === 'ufrag') fields.ufrag = value;
    else if (key === 'network-id') fields['network-id'] = value;
    else if (key === 'network-cost') fields['network-cost'] = value;
    else continue;
    i += 1;
  }
  return fields;
}

export function redactCandidateFields(fields) {
  const out = {};
  CANDIDATE_FIELDS.forEach((key) => {
    const value = fields[key] || '';
    if (!value) {
      out[key] = '';
      return;
    }
    if (key === 'ip' || key === 'raddr') out[key] = `${addressKind(value)} ${redactAddress(value)}`;
    else out[key] = value;
  });
  return out;
}

function candidateLines(sdp) {
  return String(sdp || '').split(/\r?\n/).filter((line) => line.startsWith('a=candidate:'));
}

function firstIceUfrag(sdp) {
  const match = String(sdp || '').match(/a=ice-ufrag:(\S+)/);
  return match ? match[1] : '';
}

/**
 * Redacted field-by-field diff of original candidate lines against the
 * compress → decompress result. Used at the sender before the SDP is encrypted.
 */
export function candidateLineReport(sdp, restoredSdp) {
  const afterSource = restoredSdp == null ? decompressSDP(compressSDP(sdp)) : restoredSdp;
  const before = candidateLines(sdp).map((line) => redactCandidateFields(parseCandidateFields(line)));
  const after = candidateLines(afterSource).map((line) => redactCandidateFields(parseCandidateFields(line)));
  const iceUfrag = firstIceUfrag(sdp);
  const restoredUfrag = firstIceUfrag(afterSource);
  const lines = [];
  const n = Math.max(before.length, after.length);
  for (let i = 0; i < n; i += 1) {
    const left = before[i] || null;
    const right = after[i] || null;
    const changed = [];
    CANDIDATE_FIELDS.forEach((key) => {
      if ((left && left[key]) !== (right && right[key])) changed.push(key);
    });
    lines.push({
      index: i,
      changed,
      before: left,
      after: right,
      ufragMatchesIce: !right || !right.ufrag || right.ufrag === restoredUfrag,
    });
  }
  return {
    same: lines.every((line) => line.changed.length === 0) && iceUfrag === restoredUfrag,
    iceUfragSame: iceUfrag === restoredUfrag,
    count: before.length,
    restoredCount: after.length,
    lines,
  };
}

/** Strip raw IPs out of a browser error string before it is written to the log. */
export function redactIceText(text) {
  return String(text || '')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (ip) => redactAddress(ip))
    .replace(/\b[0-9a-fA-F:]{2,}(?::[0-9a-fA-F:]{0,4}){2,}\b/g, (ip) => redactAddress(ip))
    .replace(/\b[0-9a-fA-F-]{8,}\.local\b/g, '*.local')
    .slice(0, 300);
}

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

/**
 * Per-section order of the lines that place ICE inside a media section.
 * Dropped lines (extmap, ssrc) are not markers, so a faithful compress
 * leaves this outline unchanged.
 */
export function sdpSections(sdp) {
  const lines = String(sdp || '').split(/\r?\n/).filter((line) => line.length > 0);
  const sections = [{ name: 'session', order: [] }];
  for (const line of lines) {
    if (line.startsWith('m=')) {
      sections.push({ name: line.split(' ')[0], order: ['m='] });
      continue;
    }
    const section = sections[sections.length - 1];
    if (line.startsWith('c=')) section.order.push('c=');
    else if (line.startsWith('a=mid:')) section.order.push('a=mid');
    else if (line.startsWith('a=ice-ufrag:')) section.order.push('a=ice-ufrag');
    else if (line.startsWith('a=ice-pwd:')) section.order.push('a=ice-pwd');
    else if (line.startsWith('a=fingerprint:')) section.order.push('a=fingerprint');
    else if (line.startsWith('a=setup:')) section.order.push(line);
    else if (line.startsWith('a=candidate:')) section.order.push(`a=candidate:${line}`);
    else if (line === 'a=end-of-candidates') section.order.push('a=end-of-candidates');
  }
  return sections.map((section) => {
    const candidateCount = section.order.filter((item) => item.startsWith('a=candidate:')).length;
    return {
      name: section.name,
      order: section.order,
      candidateCount,
      endOfCandidates: section.order.includes('a=end-of-candidates'),
      candidatesInsideMedia: section.name.startsWith('m=') && candidateCount > 0,
    };
  });
}

export function summarizeIceReport(stats) {
  const typeCounts = {};
  const localCandidates = [];
  const remoteCandidates = [];
  const transports = [];
  const each = stats && typeof stats.forEach === 'function'
    ? (fn) => stats.forEach(fn)
    : null;
  if (!each) {
    return { typeCounts, localCandidates, remoteCandidates, transports, pairs: [] };
  }
  each((stat) => {
    const kind = stat?.type || 'unknown';
    typeCounts[kind] = (typeCounts[kind] || 0) + 1;
    if (kind === 'local-candidate' || kind === 'remote-candidate') {
      const address = stat.address || stat.ip || '';
      const row = {
        typ: stat.candidateType || null,
        protocol: stat.protocol || null,
        kind: addressKind(address),
        addr: redactAddress(address),
        port: stat.port ?? null,
      };
      if (kind === 'local-candidate') localCandidates.push(row);
      else remoteCandidates.push(row);
    } else if (kind === 'transport') {
      transports.push({
        dtlsState: stat.dtlsState || null,
        iceState: stat.iceState || null,
        selectedCandidatePairId: stat.selectedCandidatePairId || null,
      });
    }
  });
  return {
    typeCounts,
    localCount: localCandidates.length,
    remoteCount: remoteCandidates.length,
    localCandidates,
    remoteCandidates,
    transports,
    pairs: summarizeIcePairs(stats),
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
