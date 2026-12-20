import { fetchTipHeight, resetTipHeightCache, tipHeightUrl } from './tipHeight';

beforeEach(() => {
  resetTipHeightCache();
});

test('tip height is read from the elektron mempool endpoint and cached briefly', async () => {
  const fetchImpl = jest.fn(async (url) => {
    expect(url).toBe(tipHeightUrl());
    expect(url).toMatch(/\/blocks\/tip\/height$/);
    return { ok: true, text: async () => '341780' };
  });
  await expect(fetchTipHeight({ fetchImpl, nowMs: 1000 })).resolves.toBe(341780);
  await expect(fetchTipHeight({ fetchImpl, nowMs: 2000 })).resolves.toBe(341780);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

test('offline or unreachable explorers fall back to the cached height or null', async () => {
  await expect(fetchTipHeight({
    fetchImpl: async () => { throw new Error('offline'); },
    nowMs: 1000,
  })).resolves.toBeNull();

  const fetchImpl = jest.fn(async () => ({ ok: true, text: async () => '100' }));
  await expect(fetchTipHeight({ fetchImpl, nowMs: 2000 })).resolves.toBe(100);
  await expect(fetchTipHeight({
    fetchImpl: async () => { throw new Error('offline'); },
    nowMs: 2000 + 61_000,
  })).resolves.toBe(100);
});
