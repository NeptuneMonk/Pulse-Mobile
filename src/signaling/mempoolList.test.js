import { fetchUnseenMempoolTxs } from './mempoolList';
import { claimHandledTx, resetHandledTxsForTests } from './signalGate';

const RING = 'aff45b966c58799150403591a7690898789b9afda1d12c363ff4614b3e9312c4';
const ME = '1AmTXWi4NQT9iqoaBMicZLrVNeSeoeoxXD';

function ringTx() {
  return {
    txid: RING,
    status: { confirmed: false },
    vin: [{ prevout: { scriptpubkey_address: '1GGXvLGmBvuRRPPD7JUFs4pWrznnP5SJPg' } }],
    vout: [{ scriptpubkey_address: ME, value: 547 }],
  };
}

beforeEach(() => {
  resetHandledTxsForTests();
});

test('a RING in the mempool list is fetched and accepted on the first poll', async () => {
  const fetched = new Set();
  const inflight = new Set();
  const calls = [];
  const tx = ringTx();
  const result = await fetchUnseenMempoolTxs({
    ids: [RING],
    fetched,
    inflight,
    fetchTx: async (id) => {
      calls.push(id);
      return { ok: true, status: 200, tx };
    },
  });

  expect(calls).toEqual([RING]);
  expect(result.fetched).toBe(1);
  expect(result.newTxids).toBe(0);
  expect(result.txs[0].txid).toBe(RING);
  expect(fetched.has(RING)).toBe(true);

  const accepted = claimHandledTx(RING, 'mempool-list', 'incoming');
  expect(accepted.claimed).toBe(true);

  const later = claimHandledTx(RING, 'address-poll', 'incoming');
  expect(later.claimed).toBe(false);
  expect(later.firstPath).toBe('mempool-list');
});

test('a failed fetch is not marked and the next poll fetches it', async () => {
  const fetched = new Set();
  const inflight = new Set();
  let attempt = 0;
  const tx = ringTx();
  const fetchTx = async () => {
    attempt += 1;
    if (attempt === 1) return { ok: false, status: 500, error: 'HTTP 500' };
    return { ok: true, status: 200, tx };
  };

  const first = await fetchUnseenMempoolTxs({
    ids: [RING], fetched, inflight, fetchTx,
  });
  expect(first.fetched).toBe(0);
  expect(first.newTxids).toBe(1);
  expect(first.errors).toEqual([{ txid: RING, status: 500, error: 'HTTP 500' }]);
  expect(fetched.has(RING)).toBe(false);

  const second = await fetchUnseenMempoolTxs({
    ids: [RING], fetched, inflight, fetchTx,
  });
  expect(second.fetched).toBe(1);
  expect(second.newTxids).toBe(0);
  expect(attempt).toBe(2);
});

test('an id already fetched is not fetched again', async () => {
  const fetched = new Set([RING]);
  let calls = 0;
  const result = await fetchUnseenMempoolTxs({
    ids: [RING],
    fetched,
    inflight: new Set(),
    fetchTx: async () => {
      calls += 1;
      return { ok: true, status: 200, tx: ringTx() };
    },
  });
  expect(calls).toBe(0);
  expect(result.fetched).toBe(0);
  expect(result.newTxids).toBe(0);
  expect(result.attempted).toBe(0);
});
