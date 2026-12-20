jest.mock('bitcoinjs-lib', () => ({
  initEccLib: () => {},
  address: {
    fromBase58Check: () => ({ hash: Buffer.alloc(20) }),
    fromBech32: () => { throw new Error('no'); },
  },
  script: { decompile: () => null },
  opcodes: { OP_RETURN: 0x6a },
  Transaction: { fromHex: () => ({}) },
  networks: { bitcoin: {}, testnet: {} },
  payments: { p2pkh: () => ({ address: '1mock' }) },
  crypto: { sha256: () => Buffer.alloc(32) },
  Psbt: function Psbt() {},
}));

jest.mock('./txBuilder', () => ({
  buildAndBroadcast: jest.fn(async () => ({ success: true, txid: 'ring-txid' })),
}));

jest.mock('./p2fk', () => ({
  buildPrivateMessageTransaction: jest.fn(async () => ({
    addresses: ['1data', '1recip', '1sender'],
    taxInsertIndex: 2,
  })),
  recoverSignedPayload: jest.fn(),
  splitSignedPayload: jest.fn(),
}));

jest.mock('./sdpCompress', () => ({
  compressSDP: (sdp) => sdp,
  decompressSDP: (sdp) => sdp,
}));

import { broadcastRing, broadcastAnswer } from './webrtcPhone';
import { buildAndBroadcast } from './txBuilder';
import { buildPrivateMessageTransaction } from './p2fk';

beforeEach(() => {
  buildAndBroadcast.mockReset();
  buildAndBroadcast.mockResolvedValue({ success: true, txid: 'ring-txid' });
  buildPrivateMessageTransaction.mockReset();
  buildPrivateMessageTransaction.mockResolvedValue({
    addresses: ['1data', '1recip', '1sender'],
    taxInsertIndex: 2,
  });
});

test('broadcastRing keeps the historical signature and sends no extra outputs by default', async () => {
  await broadcastRing('1recip', 'aa', 'bb', 'v=0', 'wif', '1sender', 'cc', 'dd', 'elektron');
  expect(buildAndBroadcast).toHaveBeenCalledTimes(1);
  const args = buildAndBroadcast.mock.calls[0];
  expect(args[3]).toEqual([]);
  expect(args[5]).toBe(547);
});

test('broadcastRing passes fundRecipientSats as a separate extra output', async () => {
  await broadcastRing(
    '1recip', 'aa', 'bb', 'v=0', 'wif', '1sender', 'cc', 'dd', 'elektron',
    { fundRecipientSats: 100000 },
  );
  const args = buildAndBroadcast.mock.calls[0];
  expect(args[3]).toEqual([{ address: '1recip', value: 100000 }]);
  expect(args[5]).toBe(547);
});

test('broadcastAnswer forwards synthetic UTXOs and keeps the old callId argument', async () => {
  const synthetic = [{ txid: 'ring', vout: 3, value: 100000, source: 'main', rawTxHex: 'aa' }];
  await broadcastAnswer('1caller', 'aa', 'bb', 'v=0', 'wif', 'elektron', 'call-1', synthetic);
  const args = buildAndBroadcast.mock.calls[0];
  expect(args[5]).toBe(548);
  expect(args[9]).toEqual(synthetic);
});
