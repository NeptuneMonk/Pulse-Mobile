/**
 * Compress an SDP string for on-chain embedding.
 * Audio-only SDPs are typically 2-4KB. We strip unnecessary lines
 * and compress to ~300-500 bytes.
 */
export function compressSDP(sdp) {
  const lines = sdp.split('\r\n').filter(l => l.length > 0);
  // Keep only lines strictly required for WebRTC connectivity.
  // Strip extmap, ssrc, and redundant c= lines to minimize transaction size.
  let seenC = false;
  const essential = lines.filter(l => {
    // Session-level
    if (l.startsWith('v=') || l.startsWith('o=') || l.startsWith('s=') || l.startsWith('t=')) return true;
    if (l.startsWith('a=group') || l.startsWith('a=msid-semantic')) return true;
    // Media descriptions
    if (l.startsWith('m=audio') || l.startsWith('m=video')) { seenC = false; return true; }
    // Keep only first c= per section
    if (l.startsWith('c=')) { if (!seenC) { seenC = true; return true; } return false; }
    // ICE + DTLS (required for connectivity)
    if (l.startsWith('a=ice-ufrag') || l.startsWith('a=ice-pwd') || l.startsWith('a=ice-options')) return true;
    if (l.startsWith('a=fingerprint') || l.startsWith('a=setup')) return true;
    // Media direction + mux
    if (l.startsWith('a=mid') || l.startsWith('a=sendrecv') || l.startsWith('a=recvonly') || l.startsWith('a=sendonly')) return true;
    if (l.startsWith('a=rtcp-mux') || l.startsWith('a=rtcp-rsize')) return true;
    // Codec lines — keep rtpmap + fmtp (needed for media negotiation)
    if (l.startsWith('a=rtpmap') || l.startsWith('a=fmtp')) return true;
    // ICE candidates
    if (l.startsWith('a=candidate') || l.startsWith('a=end-of-candidates')) return true;
    return false;
  });
  return essential.join('\n');
}

/**
 * Decompress a compressed SDP back to standard format.
 */
export function decompressSDP(compressed) {
  return compressed.split('\n').join('\r\n') + '\r\n';
}
