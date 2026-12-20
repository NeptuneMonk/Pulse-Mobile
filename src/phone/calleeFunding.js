/**
 * Low-balance callee funding: decide when to prompt, validate a send amount,
 * and format ELEK for the terminal prompt.
 *
 * Answer thresholds sit at the top of the typical ANSW cost ranges so a
 * callee who looks funded can still pay the answer transaction:
 *   audio ANSW  ~35,000–50,000 sats  → prompt below 50,000 sats
 *   video ANSW  ~60,000–100,000 sats → prompt below 100,000 sats
 *
 * The in-repo estimator (signalCost.js, 500-char audio / 1400-char video SDP,
 * one input, fee rate 3) is lower: audio ANSW need 25,822 sats, video ANSW
 * need 55,072 sats. Real answers can use more inputs or a higher fee, so the
 * prompt uses the conservative ceilings above. Zero balance is always below
 * both thresholds.
 *
 * signalLevel.js "empty" is balance <= 0 and "low" is below the voice RING
 * estimate (30,976 sats). Those meter bands describe the local phone, not
 * whether a remote callee can broadcast ANSW, so they are not the prompt cut.
 *
 * The explorer lookup sees the contact's published signaling address, which
 * now receives leftover change. Coins still sitting on an older derived
 * change address stay invisible until that phone spends them; CALL ANYWAY
 * covers that remainder and a failed lookup.
 */

import { signalEstimates } from './signalLevel';

export const ATOMS_PER_ELEK = 100000000;
export const BALANCE_CHECK_TIMEOUT_MS = 4500;

/** Default gift: 0.001 ELEK. Covers audio and video ANSW at the high end. */
export const DEFAULT_FUND_SATS = 100000;
export const DEFAULT_FUND_ELEK = '0.001';

/** Manual sends must clear this floor (0.0001 ELEK). Well above RING dust 547. */
export const MIN_FUND_SATS = 10000;
export const MIN_FUND_ELEK = '0.0001';

/** Above 1 ELEK, require a second confirm so a fat-finger extra zero is caught. */
export const LARGE_FUND_SATS = ATOMS_PER_ELEK;

export const AUDIO_ANSWER_THRESHOLD_SATS = 50000;
export const VIDEO_ANSWER_THRESHOLD_SATS = 100000;

export function answerThresholdSats(callType) {
  return callType === 'video' ? VIDEO_ANSWER_THRESHOLD_SATS : AUDIO_ANSWER_THRESHOLD_SATS;
}

/**
 * True when the contact's visible signaling-address balance cannot pay ANSW.
 * A missing or non-finite total is treated as "unknown", not as low: the
 * caller proceeds without a prompt when the explorer check failed.
 */
export function needsCalleeFundingPrompt(balanceTotal, callType) {
  if (balanceTotal == null || !Number.isFinite(Number(balanceTotal))) return false;
  return Number(balanceTotal) < answerThresholdSats(callType);
}

export function formatElek(sats) {
  const amount = Number(sats);
  if (!Number.isFinite(amount) || amount === 0) return '0 ELEK';
  const whole = amount / ATOMS_PER_ELEK;
  const text = whole.toFixed(8).replace(/\.?0+$/, '');
  return `${text} ELEK`;
}

/**
 * Parse an ELEK amount into integer leptons. Rejects empty, non-numeric,
 * more than 8 decimal places, and values below the dust floor.
 */
export function parseElekToSats(text) {
  const raw = String(text || '').trim();
  if (!raw) return { ok: false, sats: 0, error: 'Enter an amount in ELEK.' };
  if (!/^\d+(\.\d{1,8})?$/.test(raw)) {
    return { ok: false, sats: 0, error: 'Use a number in ELEK.' };
  }
  const [wholePart, fracPart = ''] = raw.split('.');
  const sats = (Number(wholePart) * ATOMS_PER_ELEK) + Number((fracPart + '00000000').slice(0, 8));
  if (!Number.isSafeInteger(sats) || sats < 0) {
    return { ok: false, sats: 0, error: 'Use a number in ELEK.' };
  }
  if (sats < MIN_FUND_SATS) {
    return {
      ok: false,
      sats,
      error: `Send at least ${MIN_FUND_ELEK} ELEK.`,
    };
  }
  return { ok: true, sats, error: '' };
}

export function ringReserveSats(callType) {
  const estimates = signalEstimates();
  return callType === 'video' ? estimates.video.need : estimates.voice.need;
}

/**
 * Validate a funding send against the dust floor, the 1 ELEK confirm gate,
 * and the caller's known balance (gift + this phone's RING cost).
 *
 * callerBalanceSats == null means the local lookup failed; skip that check
 * and let the later broadcast report a shortfall.
 */
export function validateFundSend({
  sats,
  callerBalanceSats = null,
  callType = 'audio',
  largeConfirmed = false,
} = {}) {
  const amount = Number(sats);
  if (!Number.isFinite(amount) || amount < MIN_FUND_SATS) {
    return {
      ok: false,
      needsLargeConfirm: false,
      error: `Send at least ${MIN_FUND_ELEK} ELEK.`,
    };
  }
  const needsLargeConfirm = amount > LARGE_FUND_SATS;
  if (needsLargeConfirm && !largeConfirmed) {
    return {
      ok: false,
      needsLargeConfirm: true,
      error: `Over 1 ELEK. Tap again to confirm ${formatElek(amount)}.`,
    };
  }
  if (callerBalanceSats != null && Number.isFinite(Number(callerBalanceSats))) {
    const have = Number(callerBalanceSats);
    const reserve = ringReserveSats(callType);
    const need = amount + reserve;
    if (have < need) {
      return {
        ok: false,
        needsLargeConfirm,
        error: `Need ${formatElek(need)}; this phone has ${formatElek(have)}.`,
      };
    }
  }
  return { ok: true, needsLargeConfirm, error: '' };
}

export function withTimeout(promise, ms, message = 'timeout') {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
