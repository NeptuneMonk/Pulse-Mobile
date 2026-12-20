import {
  AUDIO_ANSWER_THRESHOLD_SATS,
  DEFAULT_FUND_SATS,
  LARGE_FUND_SATS,
  MIN_FUND_SATS,
  VIDEO_ANSWER_THRESHOLD_SATS,
  answerThresholdSats,
  formatElek,
  needsCalleeFundingPrompt,
  parseElekToSats,
  ringReserveSats,
  validateFundSend,
} from './calleeFunding';
import { estimateCallSats } from '../signaling/signalCost';

test('answer thresholds sit at the documented audio and video ceilings', () => {
  expect(AUDIO_ANSWER_THRESHOLD_SATS).toBe(50000);
  expect(VIDEO_ANSWER_THRESHOLD_SATS).toBe(100000);
  expect(answerThresholdSats('audio')).toBe(50000);
  expect(answerThresholdSats('video')).toBe(100000);
  expect(DEFAULT_FUND_SATS).toBe(100000);
  expect(DEFAULT_FUND_SATS).toBeGreaterThanOrEqual(VIDEO_ANSWER_THRESHOLD_SATS);
});

test('the formula ANSW estimate stays below the prompt thresholds', () => {
  const audio = estimateCallSats('x'.repeat(500), 'ANSW');
  const video = estimateCallSats('x'.repeat(1400), 'ANSW');
  expect(audio.need).toBe(25822);
  expect(video.need).toBe(55072);
  expect(audio.need).toBeLessThan(AUDIO_ANSWER_THRESHOLD_SATS);
  expect(video.need).toBeLessThan(VIDEO_ANSWER_THRESHOLD_SATS);
});

test('zero and too-low balances prompt; enough credit and a failed lookup do not', () => {
  expect(needsCalleeFundingPrompt(0, 'audio')).toBe(true);
  expect(needsCalleeFundingPrompt(0, 'video')).toBe(true);
  expect(needsCalleeFundingPrompt(12000, 'audio')).toBe(true);
  expect(needsCalleeFundingPrompt(49999, 'audio')).toBe(true);
  expect(needsCalleeFundingPrompt(50000, 'audio')).toBe(false);
  expect(needsCalleeFundingPrompt(60000, 'video')).toBe(true);
  expect(needsCalleeFundingPrompt(100000, 'video')).toBe(false);
  expect(needsCalleeFundingPrompt(null, 'audio')).toBe(false);
  expect(needsCalleeFundingPrompt(undefined, 'video')).toBe(false);
  expect(needsCalleeFundingPrompt(Number.NaN, 'audio')).toBe(false);
});

test('ELEK formatting matches the prompt examples', () => {
  expect(formatElek(0)).toBe('0 ELEK');
  expect(formatElek(12000)).toBe('0.00012 ELEK');
  expect(formatElek(100000)).toBe('0.001 ELEK');
});

test('manual amounts must be numeric and above the dust floor', () => {
  expect(parseElekToSats('').ok).toBe(false);
  expect(parseElekToSats('abc').ok).toBe(false);
  expect(parseElekToSats('0.00001').ok).toBe(false);
  expect(parseElekToSats('0.00009999').ok).toBe(false);
  expect(parseElekToSats('-1').ok).toBe(false);
  expect(parseElekToSats('1.123456789').ok).toBe(false);
  expect(parseElekToSats('0.0001')).toEqual({ ok: true, sats: MIN_FUND_SATS, error: '' });
  expect(parseElekToSats('0.001')).toEqual({ ok: true, sats: 100000, error: '' });
  expect(parseElekToSats('0.005')).toEqual({ ok: true, sats: 500000, error: '' });
  expect(parseElekToSats('1')).toEqual({ ok: true, sats: 100000000, error: '' });
});

test('a send above 1 ELEK needs a second confirm', () => {
  const first = validateFundSend({ sats: LARGE_FUND_SATS + 1, largeConfirmed: false });
  expect(first.ok).toBe(false);
  expect(first.needsLargeConfirm).toBe(true);
  expect(first.error).toMatch(/Over 1 ELEK/);
  const second = validateFundSend({
    sats: LARGE_FUND_SATS + 1,
    largeConfirmed: true,
    callerBalanceSats: 1e12,
  });
  expect(second.ok).toBe(true);
});

test('a known caller balance must cover the gift plus this phone RING reserve', () => {
  const reserve = ringReserveSats('audio');
  const short = validateFundSend({
    sats: DEFAULT_FUND_SATS,
    callerBalanceSats: DEFAULT_FUND_SATS,
    callType: 'audio',
  });
  expect(short.ok).toBe(false);
  expect(short.error).toMatch(/this phone has/);
  const enough = validateFundSend({
    sats: DEFAULT_FUND_SATS,
    callerBalanceSats: DEFAULT_FUND_SATS + reserve,
    callType: 'audio',
  });
  expect(enough.ok).toBe(true);
  const unknown = validateFundSend({
    sats: DEFAULT_FUND_SATS,
    callerBalanceSats: null,
    callType: 'audio',
  });
  expect(unknown.ok).toBe(true);
});
