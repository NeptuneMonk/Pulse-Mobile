import { estimateCallSats, secPayloadBytes } from './signalCost';
import {
  CALL_MAX_AGE_MS, createSeenCalls, judgeCall,
} from './callAuth';

const NOW = 1_733_700_000_000;

function ringInput(overrides = {}) {
  return {
    kind: 'RING',
    signaturePresent: true,
    signatureValid: true,
    signerAddress: '1AAA',
    claimedAddress: '1AAA',
    claimedPkx: 'ab',
    claimedPky: 'cd',
    signerPkx: 'ab',
    signerPky: 'cd',
    timestampMs: NOW,
    callId: null,
    expectedCallId: null,
    dialedAddress: null,
    payloadHash: 'hash-1',
    now: NOW,
    seen: createSeenCalls(),
    ...overrides,
  };
}

test('a fresh ring from the signing identity is accepted', () => {
  const decision = judgeCall(ringInput());
  expect(decision).toEqual({ ok: true, legacy: false, reason: null });
});

test('a signer that does not match the claimed address is rejected', () => {
  const decision = judgeCall(ringInput({ claimedAddress: '1BBB' }));
  expect(decision.ok).toBe(false);
  expect(decision.reason).toBe('wrong-signer');
});

test('a ring older than the window is rejected', () => {
  const decision = judgeCall(ringInput({ timestampMs: NOW - CALL_MAX_AGE_MS - 1000 }));
  expect(decision.reason).toBe('expired');
});

test('the same payload under a new txid is rejected as a replay', () => {
  const seen = createSeenCalls();
  const first = judgeCall(ringInput({ seen }));
  const second = judgeCall(ringInput({ seen }));
  expect(first.ok).toBe(true);
  expect(second.reason).toBe('replay');
});

test('an answer is accepted only from the dialed identity and this ring', () => {
  const seen = createSeenCalls();
  const ok = judgeCall(ringInput({
    kind: 'ANSW',
    dialedAddress: '1AAA',
    callId: 'ringtxid',
    expectedCallId: 'ringtxid',
    seen,
  }));
  expect(ok.ok).toBe(true);
  const wrongPeer = judgeCall(ringInput({
    kind: 'ANSW',
    signerAddress: '1CCC',
    dialedAddress: '1AAA',
    callId: 'ringtxid',
    expectedCallId: 'ringtxid',
    payloadHash: 'hash-2',
  }));
  expect(wrongPeer.reason).toBe('wrong-signer');
  const stale = judgeCall(ringInput({
    kind: 'ANSW',
    dialedAddress: '1AAA',
    callId: 'old-ring',
    expectedCallId: 'ringtxid',
    payloadHash: 'hash-3',
  }));
  expect(stale.reason).toBe('stale-call');
});

test('an older payload with a valid signer is legacy, not rejected', () => {
  const decision = judgeCall(ringInput({
    kind: 'ANSW',
    dialedAddress: '1AAA',
    timestampMs: null,
    callId: null,
    expectedCallId: 'ringtxid',
    payloadHash: 'legacy',
  }));
  expect(decision).toEqual({ ok: true, legacy: true, reason: 'legacy-unverified' });
});

test('a bad signature is rejected even for a legacy payload', () => {
  const decision = judgeCall(ringInput({ signaturePresent: true, signatureValid: false, timestampMs: null }));
  expect(decision.reason).toBe('bad-signature');
});

test('the timestamp salt and the answer call id add a measured payload cost', () => {
  const video = 2505;
  const audio = 807;
  const saltGrowth = '<<-1733700000>>'.length - '<<-99999>>'.length;
  const answerMark = `\na=pulse-call:${'a'.repeat(64)}`.length;
  const videoRing = {
    before: estimateCallSats('x'.repeat(video), 'RING').need,
    after: estimateCallSats('x'.repeat(video + saltGrowth), 'RING').need,
    bytes: secPayloadBytes('x'.repeat(video + saltGrowth), 'RING') - secPayloadBytes('x'.repeat(video), 'RING'),
  };
  const audioRing = {
    before: estimateCallSats('x'.repeat(audio), 'RING').need,
    after: estimateCallSats('x'.repeat(audio + saltGrowth), 'RING').need,
  };
  const videoAnswer = {
    before: estimateCallSats('x'.repeat(video), 'ANSW').need,
    after: estimateCallSats('x'.repeat(video + saltGrowth + answerMark), 'ANSW').need,
  };
  expect(saltGrowth).toBe(5);
  expect(answerMark).toBe(78);
  expect(videoRing.after).toBeGreaterThanOrEqual(videoRing.before);
  expect(videoAnswer.after).toBeGreaterThan(videoAnswer.before);
  expect(audioRing.after).toBeGreaterThanOrEqual(audioRing.before);
});
