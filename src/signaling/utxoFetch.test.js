import { fetchUtxos, UTXO_FETCH_ATTEMPTS, UTXO_FETCH_TIMEOUT_MS } from './utxoFetch';

function harness(load) {
  const log = [];
  const delays = [];
  const getUTXOs = jest.fn(load);
  return {
    log,
    delays,
    getUTXOs,
    deps: {
      getUTXOs,
      log: (entry) => log.push(entry),
      sleep: async (ms) => { delays.push(ms); },
    },
  };
}

test('a failed lookup is retried and then a later success is returned', async () => {
  const calls = [];
  const { deps, log, delays, getUTXOs } = harness(async () => {
    calls.push(1);
    if (calls.length < 3) throw new Error('Explorer HTTP 502: bad gateway');
    return [{ txid: 'aa', vout: 1, value: 442035, confirmed: true }];
  });
  const rows = await fetchUtxos('15f2puhBGuSKHhj9Va48ffG6LPEojmSbfu', 'elektron', deps);
  expect(rows).toEqual([{
    txid: 'aa',
    vout: 1,
    value: 442035,
    status: { confirmed: true },
  }]);
  expect(getUTXOs).toHaveBeenCalledTimes(3);
  expect(getUTXOs).toHaveBeenCalledWith('15f2puhBGuSKHhj9Va48ffG6LPEojmSbfu', { timeout: UTXO_FETCH_TIMEOUT_MS });
  expect(delays).toEqual([400, 800]);
  expect(log.map((entry) => entry.status)).toEqual(['error', 'error', 'ok']);
  expect(log[0]).toMatchObject({ attempt: 1, error: 'Explorer HTTP 502: bad gateway' });
  expect(log[2]).toMatchObject({ attempt: 3, status: 'ok', count: 1 });
});

test('three failures throw a network error instead of an empty wallet', async () => {
  const { deps, log } = harness(async () => {
    throw new Error('The operation was aborted due to timeout');
  });
  await expect(fetchUtxos('1AmTXWi4NQT9iqoaBMicZLrVNeSeoeoxXD', 'elektron', deps))
    .rejects.toThrow('Wallet lookup failed (network): The operation was aborted due to timeout');
  expect(log).toHaveLength(UTXO_FETCH_ATTEMPTS);
  expect(log.every((entry) => entry.status === 'error')).toBe(true);
});

test('a successful empty response stays empty and is not a network error', async () => {
  const { deps, log, delays } = harness(async () => []);
  await expect(fetchUtxos('16ky8Z5Rcpto3tH8hZZS1Aoxc4hAZJ5hCf', 'elektron', deps)).resolves.toEqual([]);
  expect(delays).toEqual([]);
  expect(log).toEqual([{
    address: '16ky8Z5Rcpto3tH8hZZS1Aoxc4hAZJ5hCf',
    attempt: 1,
    status: 'ok',
    count: 0,
  }]);
});

test('a 547 lepton output from a successful response is kept', async () => {
  const { deps } = harness(async () => [{ txid: 'bb', vout: 0, value: 547, confirmed: true }]);
  const rows = await fetchUtxos('1AmTXWi4NQT9iqoaBMicZLrVNeSeoeoxXD', 'elektron', deps);
  expect(rows[0].value).toBe(547);
});
