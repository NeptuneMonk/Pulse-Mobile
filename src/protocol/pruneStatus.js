/**
 * Elektron prune-age helpers for on-chain Pulse records.
 *
 * Nodes drop history after 197,280 blocks (~137 days at 60 s/block).
 * Reminders start at 129,600 blocks (~90 days). Banner snooze follows
 * the staged schedule used by the later UI PRs.
 */
import { getChainParams } from '../config/chain';

export const ELEKTRON_PRUNE_DEPTH_BLOCKS = 197280;
export const REMINDER_THRESHOLD_BLOCKS = 129600;
export const SNOOZE_DAYS = 5;
export const BLOCKS_PER_DAY = 1440;
export const URGENT_START_DAY = 125;
export const CRITICAL_START_DAY = 134;

function finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function daysFromBlocks(blocks) {
  return blocks / BLOCKS_PER_DAY;
}

/**
 * @param {object} input
 * @param {number} [input.publishedBlockHeight]
 * @param {number} [input.currentTipHeight]
 * @param {number} [input.publishedAtMs]
 * @param {number} [input.nowMs]
 * @param {number} [input.snoozeUntilMs]
 */
export function computePruneStatus({
  publishedBlockHeight,
  currentTipHeight,
  publishedAtMs,
  nowMs,
  snoozeUntilMs,
} = {}) {
  const params = getChainParams();
  const pruneBlocks = params.pruneBlocks || ELEKTRON_PRUNE_DEPTH_BLOCKS;
  const blockSeconds = params.blockSeconds || 60;
  const publishedHeight = finiteNumber(publishedBlockHeight);
  const tipHeight = finiteNumber(currentTipHeight);
  const publishedAt = finiteNumber(publishedAtMs);
  const now = finiteNumber(nowMs) ?? Date.now();

  let ageBlocks = null;
  if (publishedHeight != null && tipHeight != null && tipHeight >= publishedHeight) {
    ageBlocks = tipHeight - publishedHeight;
  } else if (publishedAt != null) {
    const ageMs = Math.max(0, now - publishedAt);
    ageBlocks = ageMs / (blockSeconds * 1000);
  } else {
    ageBlocks = 0;
  }

  const remainingBlocks = Math.max(0, pruneBlocks - ageBlocks);
  const ageDays = daysFromBlocks(ageBlocks);
  const remainingDays = daysFromBlocks(remainingBlocks);

  let stage = 'ok';
  if (ageBlocks >= pruneBlocks || ageDays >= (params.pruneDays || 137)) {
    stage = 'expired';
  } else if (ageDays >= CRITICAL_START_DAY) {
    stage = 'critical';
  } else if (ageDays >= URGENT_START_DAY) {
    stage = 'urgent';
  } else if (ageBlocks >= REMINDER_THRESHOLD_BLOCKS || ageDays >= 90) {
    stage = 'remind';
  }

  let maxSnoozeDays = 0;
  if (stage === 'remind') maxSnoozeDays = SNOOZE_DAYS;
  if (stage === 'urgent') maxSnoozeDays = remainingDays < 5 ? 1 : SNOOZE_DAYS;
  if (stage === 'critical') maxSnoozeDays = 1;
  if (stage === 'expired' || stage === 'ok') maxSnoozeDays = 0;

  const snoozeUntil = finiteNumber(snoozeUntilMs);
  const snoozed = snoozeUntil != null && now < snoozeUntil && stage !== 'expired';
  const shouldShowBanner = stage !== 'ok' && !snoozed;

  return {
    ageDays,
    remainingDays,
    remainingBlocks,
    stage,
    shouldShowBanner,
    maxSnoozeDays,
  };
}
