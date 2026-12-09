/**
 * The explorer returns the node's sendrawtransaction text. Code -26 is a
 * policy reject; the message after it is the reason (conflict, ancestor
 * chain, fee). Keep that text instead of collapsing every 400 into one line.
 */

export function rpcRejectReason(message) {
  const text = String(message || '');
  const embedded = text.match(/\{[^{}]*\}/);
  if (embedded) {
    try {
      const parsed = JSON.parse(embedded[0]);
      if (parsed && parsed.message) return String(parsed.message);
    } catch { /* the body is not JSON */ }
  }
  return text.replace(/^Explorer HTTP \d+:\s*/, '').trim();
}

export function explainBroadcastError(message) {
  const msg = String(message || 'Broadcast failed');
  const reason = rpcRejectReason(msg);
  if (/too-long-mempool-chain|too many unconfirmed ancestors/i.test(msg)) {
    return `Too many pending transactions (${reason}). Wait for a block confirmation before trying again.`;
  }
  if (/txn-mempool-conflict|missingorspent|bad-txns-inputs-missingorspent/i.test(msg)) {
    return `Those coins are already spent by a pending transaction (${reason}). Wait for it to confirm, then try again.`;
  }
  if (/insufficient fee|rejecting replacement|min relay fee/i.test(msg)) {
    const error = new Error('fee_too_low');
    error.retryable = true;
    error.reason = reason;
    return error;
  }
  if (/^Explorer HTTP \d+:/.test(msg)) return msg;
  return reason ? `Broadcast failed: ${reason}` : 'Broadcast failed';
}
