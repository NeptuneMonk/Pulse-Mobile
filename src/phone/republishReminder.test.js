import {
  computeRepublishReminder,
  displayRemainingDays,
  reminderCopy,
  snoozeUntilFromStatus,
} from './republishReminder';

const DAY_MS = 24 * 60 * 60 * 1000;
const BLOCKS_PER_DAY = 1440;

function publishedAtAge(days, extras = {}) {
  return {
    txid: 'ab'.repeat(32),
    seq: 1,
    publishedAtMs: 1_700_000_000_000 - days * DAY_MS,
    publishedBlockHeight: extras.publishedBlockHeight || 0,
    ...extras,
  };
}

test('no published record hides the reminder', () => {
  const reminder = computeRepublishReminder({
    published: null,
    backup: null,
    nowMs: 1_700_000_000_000,
  });
  expect(reminder.hasPublishedRecord).toBe(false);
  expect(reminder.shouldShowBanner).toBe(false);
  expect(reminder.showMeDot).toBe(false);
});

test('ok stage stays hidden before day 90', () => {
  const reminder = computeRepublishReminder({
    published: publishedAtAge(20),
    backup: null,
    nowMs: 1_700_000_000_000,
    snoozeUntilMs: 0,
  });
  expect(reminder.stage).toBe('ok');
  expect(reminder.shouldShowBanner).toBe(false);
});

test('the older of profile and backup drives the reminder stage', () => {
  const nowMs = 1_700_000_000_000;
  const reminder = computeRepublishReminder({
    published: {
      txid: 'aa'.repeat(32),
      publishedAtMs: nowMs - 40 * DAY_MS,
      publishedBlockHeight: 200000,
    },
    backup: {
      txid: 'bb'.repeat(32),
      publishedAtMs: nowMs - 10 * DAY_MS,
      publishedBlockHeight: 200000 - 100 * BLOCKS_PER_DAY,
    },
    currentTipHeight: 200000,
    nowMs,
    snoozeUntilMs: 0,
  });
  expect(reminder.source).toBe('backup');
  expect(reminder.stage).toBe('remind');
});

test('pending height 0 falls back to timestamp age', () => {
  const nowMs = 1_700_000_000_000;
  const reminder = computeRepublishReminder({
    published: publishedAtAge(91),
    currentTipHeight: 400000,
    nowMs,
    snoozeUntilMs: 0,
  });
  expect(reminder.stage).toBe('remind');
});

test('staged copy uses days remaining and never raw block heights', () => {
  const remind = reminderCopy({ stage: 'remind', remainingDays: 46.2, maxSnoozeDays: 5 });
  expect(remind.message).toBe('Keep your short Pulse ID & contact backup active — re-publish within 47 days before network cleanup.');
  expect(remind.secondaryLabel).toBe('Remind in 5 days');
  expect(remind.message).not.toMatch(/block/i);

  const urgent = reminderCopy({ stage: 'urgent', remainingDays: 8, maxSnoozeDays: 5 });
  expect(urgent.message).toMatch(/expire in 8 days/);
  expect(urgent.secondaryLabel).toBe('Snooze 5 days');

  const tight = reminderCopy({ stage: 'urgent', remainingDays: 3.2, maxSnoozeDays: 1 });
  expect(tight.secondaryLabel).toBe('Remind tomorrow');

  const critical = reminderCopy({ stage: 'critical', remainingDays: 2.1, maxSnoozeDays: 1 });
  expect(critical.message).toMatch(/Expiring in 3 days/);
  expect(critical.secondaryLabel).toBe('Later today');

  const expired = reminderCopy({ stage: 'expired', remainingDays: 0, maxSnoozeDays: 0 });
  expect(expired.primaryLabel).toBe('Re-publish');
  expect(expired.secondaryLabel).toBeNull();
});

test('snooze duration follows maxSnoozeDays so it cannot sleep past expiry', () => {
  const nowMs = 1_700_000_000_000;
  expect(snoozeUntilFromStatus({ maxSnoozeDays: 5 }, nowMs)).toBe(nowMs + 5 * DAY_MS);
  expect(snoozeUntilFromStatus({ maxSnoozeDays: 1 }, nowMs)).toBe(nowMs + DAY_MS);
  expect(snoozeUntilFromStatus({ maxSnoozeDays: 0 }, nowMs)).toBe(0);
  expect(displayRemainingDays(0.2)).toBe(1);
});

test('an active call hides the banner without clearing the Me indicator', () => {
  const reminder = computeRepublishReminder({
    published: publishedAtAge(100),
    nowMs: 1_700_000_000_000,
    snoozeUntilMs: 0,
    callBusy: true,
  });
  expect(reminder.stage).toBe('remind');
  expect(reminder.shouldShowBanner).toBe(false);
  expect(reminder.showMeDot).toBe(true);
  expect(reminder.hiddenForCall).toBe(true);
});
