/**
 * Compress an SDP string for on-chain embedding.
 * Audio-only SDPs are typically 2-4KB. We strip unnecessary lines
 * and compress to ~300-500 bytes.
 *
 * BUNDLE repeats the same ICE candidates on every m-line. Those copies
 * are dropped from every bundled section after the first. TCP host
 * candidates on port 9 (tcptype active) are dropped everywhere. Each
 * section keeps its own ice-ufrag, ice-pwd, fingerprint, setup, and mid.
 * decompressSDP does not trim, so an older payload still restores.
 */
export function compressSDP(sdp) {
  return compressPrepared(sdp, true).sdp;
}

/** Compressed sizes before and after the bundle/TCP trim. */
export function sdpTrimReport(sdp) {
  const before = compressPrepared(sdp, false);
  const after = compressPrepared(sdp, true);
  return {
    bytesBeforeTrim: before.sdp.length,
    bytesAfterTrim: after.sdp.length,
    droppedCandidates: before.candidates - after.candidates,
  };
}

export function compressPrepared(sdp, trim) {
  const lines = String(sdp || '').split(/\r?\n/).filter((line) => line.length > 0);
  let seenC = false;
  const essential = lines.filter((line) => {
    if (line.startsWith('v=') || line.startsWith('o=') || line.startsWith('s=') || line.startsWith('t=')) return true;
    if (line.startsWith('a=group') || line.startsWith('a=msid-semantic')) return true;
    if (line.startsWith('m=audio') || line.startsWith('m=video')) { seenC = false; return true; }
    if (line.startsWith('c=')) { if (!seenC) { seenC = true; return true; } return false; }
    if (line.startsWith('a=ice-ufrag') || line.startsWith('a=ice-pwd') || line.startsWith('a=ice-options')) return true;
    if (line.startsWith('a=fingerprint') || line.startsWith('a=setup')) return true;
    if (line.startsWith('a=mid') || line.startsWith('a=sendrecv') || line.startsWith('a=recvonly') || line.startsWith('a=sendonly')) return true;
    if (line.startsWith('a=rtcp-mux') || line.startsWith('a=rtcp-rsize')) return true;
    if (line.startsWith('a=rtpmap') || line.startsWith('a=fmtp')) return true;
    if (line.startsWith('a=candidate') || line === 'a=end-of-candidates') return true;
    return false;
  });
  const output = trim ? trimBundledCandidates(essential) : essential;
  return {
    sdp: output.join('\n'),
    candidates: output.filter((line) => line.startsWith('a=candidate:')).length,
  };
}

function candidateField(parts, name) {
  const index = parts.indexOf(name);
  return index >= 0 ? (parts[index + 1] || '') : '';
}

/** Active TCP host candidates on port 9 cannot receive, and the relay is UDP. */
export function isUselessTcpHost(line) {
  if (!line.startsWith('a=candidate:')) return false;
  const parts = line.slice('a=candidate:'.length).split(/\s+/);
  return (parts[2] || '').toLowerCase() === 'tcp'
    && parts[5] === '9'
    && candidateField(parts, 'typ') === 'host'
    && candidateField(parts, 'tcptype') === 'active';
}

function sectionMid(lines) {
  const mid = lines.find((line) => line.startsWith('a=mid:'));
  return mid ? mid.slice('a=mid:'.length).trim() : '';
}

export function trimBundledCandidates(lines) {
  const bundleLine = lines.find((line) => line.startsWith('a=group:BUNDLE'));
  const bundledMids = bundleLine
    ? bundleLine.slice('a=group:BUNDLE'.length).trim().split(/\s+/).filter(Boolean)
    : [];
  const firstMid = bundledMids[0] || '';
  const sections = [{ lines: [] }];
  for (const line of lines) {
    if (line.startsWith('m=')) sections.push({ lines: [line] });
    else sections[sections.length - 1].lines.push(line);
  }
  const kept = [];
  for (const section of sections) {
    const mid = sectionMid(section.lines);
    const bundledLater = firstMid && bundledMids.includes(mid) && mid !== firstMid;
    for (const line of section.lines) {
      if (isUselessTcpHost(line)) continue;
      if (bundledLater && (line.startsWith('a=candidate:') || line === 'a=end-of-candidates')) continue;
      kept.push(line);
    }
  }
  return kept;
}

/**
 * Decompress a compressed SDP back to standard format.
 * This does not trim. Payloads from older builds restore as they were sent.
 */
export function decompressSDP(compressed) {
  return String(compressed || '').split('\n').join('\r\n') + '\r\n';
}
