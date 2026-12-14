import { explainBroadcastError, rpcRejectReason } from './broadcastError';

test('a -26 body keeps the node reject reason', () => {
  const body = 'Explorer HTTP 400: sendrawtransaction RPC error: {"code":-26,"message":"txn-mempool-conflict"}';
  expect(rpcRejectReason(body)).toBe('txn-mempool-conflict');
  expect(explainBroadcastError(body)).toContain('txn-mempool-conflict');
  expect(explainBroadcastError(body)).toContain('already spent');
});

test('a bare -26 line is still the error text', () => {
  const body = 'Explorer HTTP 400: sendrawtransaction RPC error code -26';
  expect(explainBroadcastError(body)).toBe(body);
});

test('too-long-mempool-chain names the reason', () => {
  const body = 'Explorer HTTP 400: sendrawtransaction RPC error code -26: too-long-mempool-chain';
  expect(explainBroadcastError(body)).toContain('too-long-mempool-chain');
  expect(explainBroadcastError(body)).toContain('pending');
});
