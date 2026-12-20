import {
  ELEKTRON_PRUNE_DEPTH_BLOCKS,
  REMINDER_THRESHOLD_BLOCKS,
  computePruneStatus,
} from './pruneStatus';

const DAY = 1440;

test('before day 90 the banner stays hidden', () => {
  const status = computePruneStatus({
    publishedBlockHeight: 1000,
    currentTipHeight: 1000 + 10 * DAY,
  });
  expect(status.stage).toBe('ok');
  expect(status.shouldShowBanner).toBe(false);
  expect(status.maxSnoozeDays).toBe(0);
});

test('days 90-124 use the remind stage and a 5-day snooze', () => {
  const status = computePruneStatus({
    publishedBlockHeight: 0,
    currentTipHeight: REMINDER_THRESHOLD_BLOCKS,
  });
  expect(status.stage).toBe('remind');
  expect(status.shouldShowBanner).toBe(true);
  expect(status.maxSnoozeDays).toBe(5);
  const later = computePruneStatus({
    publishedBlockHeight: 0,
    currentTipHeight: 124 * DAY,
  });
  expect(later.stage).toBe('remind');
  expect(later.maxSnoozeDays).toBe(5);
});

test('urgent stage starts at day 125 and caps snooze under 5 remaining days', () => {
  const urgent = computePruneStatus({
    publishedBlockHeight: 0,
    currentTipHeight: 125 * DAY,
  });
  expect(urgent.stage).toBe('urgent');
  expect(urgent.remainingDays).toBeGreaterThanOrEqual(5);
  expect(urgent.maxSnoozeDays).toBe(5);

  const tight = computePruneStatus({
    publishedBlockHeight: 0,
    currentTipHeight: 133 * DAY,
  });
  expect(tight.stage).toBe('urgent');
  expect(tight.remainingDays).toBeLessThan(5);
  expect(tight.maxSnoozeDays).toBe(1);
});

test('days 134-137 are critical with a 1-day snooze', () => {
  const status = computePruneStatus({
    publishedBlockHeight: 0,
    currentTipHeight: 134 * DAY,
  });
  expect(status.stage).toBe('critical');
  expect(status.maxSnoozeDays).toBe(1);
  expect(status.shouldShowBanner).toBe(true);
});

test('at or past 197280 blocks the record is expired', () => {
  const status = computePruneStatus({
    publishedBlockHeight: 10,
    currentTipHeight: 10 + ELEKTRON_PRUNE_DEPTH_BLOCKS,
  });
  expect(status.stage).toBe('expired');
  expect(status.remainingBlocks).toBe(0);
  expect(status.shouldShowBanner).toBe(true);
  expect(status.maxSnoozeDays).toBe(0);
});

test('timestamp age is used when block heights are missing', () => {
  const publishedAtMs = 1_700_000_000_000;
  const nowMs = publishedAtMs + 90 * 24 * 60 * 60 * 1000;
  const status = computePruneStatus({ publishedAtMs, nowMs });
  expect(status.stage).toBe('remind');
  expect(status.ageDays).toBeGreaterThanOrEqual(90);
});

test('block height is preferred over timestamps when both are present', () => {
  const status = computePruneStatus({
    publishedBlockHeight: 100,
    currentTipHeight: 100 + 20 * DAY,
    publishedAtMs: 1,
    nowMs: 1 + 120 * 24 * 60 * 60 * 1000,
  });
  expect(status.stage).toBe('ok');
  expect(status.ageDays).toBe(20);
});

test('an active snooze hides the banner until it expires', () => {
  const nowMs = 1_700_000_000_000;
  const status = computePruneStatus({
    publishedBlockHeight: 0,
    currentTipHeight: REMINDER_THRESHOLD_BLOCKS,
    nowMs,
    snoozeUntilMs: nowMs + 1000,
  });
  expect(status.stage).toBe('remind');
  expect(status.shouldShowBanner).toBe(false);
});
