/**
 * Combined PLSP / PLSB prune reminder for the 90-day banner.
 * Uses computePruneStatus and the persisted publish metadata. Never
 * broadcasts; the UI must wait for an explicit Re-publish tap.
 */
import { computePruneStatus } from '../protocol/pruneStatus';
import {
  loadLastContactsBackup,
  loadLastPublished,
  loadRepublishSnoozeUntilMs,
} from '../storage/profileState';

const DAY_MS = 24 * 60 * 60 * 1000;

export function usableBlockHeight(value) {
  const height = Number(value);
  return Number.isFinite(height) && height > 0 ? height : null;
}

export function displayRemainingDays(remainingDays) {
  const n = Number(remainingDays);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(1, Math.ceil(n));
}

function recordInput(meta) {
  if (!meta || !meta.txid) return null;
  return {
    publishedBlockHeight: usableBlockHeight(meta.publishedBlockHeight),
    publishedAtMs: Number(meta.publishedAtMs) || null,
  };
}

function statusForRecord(meta, { currentTipHeight, nowMs, snoozeUntilMs }) {
  const input = recordInput(meta);
  if (!input) return null;
  return computePruneStatus({
    publishedBlockHeight: input.publishedBlockHeight == null ? undefined : input.publishedBlockHeight,
    currentTipHeight: usableBlockHeight(currentTipHeight) == null ? undefined : usableBlockHeight(currentTipHeight),
    publishedAtMs: input.publishedAtMs == null ? undefined : input.publishedAtMs,
    nowMs,
    snoozeUntilMs: snoozeUntilMs || undefined,
  });
}

function olderStatus(left, right) {
  if (!left) return right;
  if (!right) return left;
  if (right.ageDays > left.ageDays) return right;
  if (right.ageDays < left.ageDays) return left;
  return right.remainingDays < left.remainingDays ? right : left;
}

export function reminderCopy(status) {
  if (!status || status.stage === 'ok') return null;
  const days = displayRemainingDays(status.remainingDays);
  if (status.stage === 'remind') {
    return {
      message: `Keep your short Pulse ID & contact backup active — re-publish within ${days} days before network cleanup.`,
      primaryLabel: 'Re-publish now',
      secondaryLabel: 'Remind in 5 days',
    };
  }
  if (status.stage === 'urgent') {
    return {
      message: `Action needed: Your short Pulse ID & contact backup expire in ${days} days.`,
      primaryLabel: 'Re-publish now',
      secondaryLabel: status.maxSnoozeDays <= 1 ? 'Remind tomorrow' : 'Snooze 5 days',
    };
  }
  if (status.stage === 'critical') {
    return {
      message: `Expiring in ${days} days — re-publish now so people can still reach your short ID.`,
      primaryLabel: 'Re-publish now',
      secondaryLabel: 'Later today',
    };
  }
  return {
    message: 'Your on-chain profile & contact backup expired. Tap Re-publish to restore your short Pulse ID.',
    primaryLabel: 'Re-publish',
    secondaryLabel: null,
  };
}

export function snoozeUntilFromStatus(status, nowMs = Date.now()) {
  const days = Number(status?.maxSnoozeDays) || 0;
  if (days <= 0) return 0;
  return nowMs + days * DAY_MS;
}

export function reminderCallBusy({ activeCall, incoming, balanceChecking, fundingPrompt } = {}) {
  return !!(activeCall || incoming || balanceChecking || fundingPrompt);
}

/**
 * @param {object} [input]
 * @param {object|null} [input.published]
 * @param {object|null} [input.backup]
 * @param {number|null} [input.currentTipHeight]
 * @param {number} [input.nowMs]
 * @param {number|null} [input.snoozeUntilMs]
 * @param {boolean} [input.callBusy]
 */
export function computeRepublishReminder({
  published = loadLastPublished(),
  backup = loadLastContactsBackup(),
  currentTipHeight = null,
  nowMs = Date.now(),
  snoozeUntilMs = loadRepublishSnoozeUntilMs(),
  callBusy = false,
} = {}) {
  const profileStatus = statusForRecord(published, { currentTipHeight, nowMs, snoozeUntilMs });
  const backupStatus = statusForRecord(backup, { currentTipHeight, nowMs, snoozeUntilMs });
  const status = olderStatus(profileStatus, backupStatus);
  if (!status) {
    return {
      hasPublishedRecord: false,
      stage: 'ok',
      ageDays: 0,
      remainingDays: 0,
      remainingBlocks: 0,
      shouldShowBanner: false,
      maxSnoozeDays: 0,
      showMeDot: false,
      showCountdown: false,
      remainingDaysLabel: 0,
      copy: null,
      source: null,
    };
  }

  const copy = reminderCopy(status);
  const reminderActive = status.stage !== 'ok';
  const hideForCall = !!callBusy;
  const source = profileStatus && backupStatus
    ? (backupStatus.ageDays > profileStatus.ageDays ? 'backup' : 'profile')
    : (backupStatus ? 'backup' : 'profile');

  return {
    ...status,
    hasPublishedRecord: true,
    shouldShowBanner: !!status.shouldShowBanner && !hideForCall,
    showMeDot: reminderActive,
    showCountdown: reminderActive,
    remainingDaysLabel: displayRemainingDays(status.remainingDays),
    copy,
    source,
    hiddenForCall: hideForCall && reminderActive,
  };
}
