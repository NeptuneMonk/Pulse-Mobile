import { callStatusCopy } from './callStatus';

test('places a call in phone words', () => {
  expect(callStatusCopy({ callState: 'initiating' }).title).toBe('Calling');
  expect(callStatusCopy({ callState: 'waiting' }).title).toBe('Ringing');
  expect(callStatusCopy({ callState: 'connecting' }).title).toBe('Connecting');
  expect(callStatusCopy({ callState: 'connected', connected: true }).title).toBe('Connected');
});

test('an empty wallet and a lookup failure are two different sentences', () => {
  const none = callStatusCopy({
    callState: 'ended',
    reason: 'outgoing-failed',
    message: 'No UTXOs available across main(1abc), change(1def), royalties(1ghi).',
  });
  expect(none.title).toBe('Failed');
  expect(none.detail).toMatch(/credit/i);
  expect(none.detail).not.toMatch(/UTXO|royalties|1abc/i);
  const empty = callStatusCopy({
    callState: 'ended',
    reason: 'outgoing-failed',
    message: 'Insufficient balance: need ~1200 sats, have 0 sats. Fund your wallet and try again.',
  });
  const lookup = callStatusCopy({
    callState: 'ended',
    reason: 'outgoing-failed',
    message: 'Wallet lookup failed (network): timeout',
  });
  expect(empty.title).toBe('Failed');
  expect(empty.detail).toMatch(/credit/i);
  expect(empty.detail).not.toMatch(/sats|WIF|UTXO/i);
  expect(lookup.detail).toMatch(/connection/i);
  expect(lookup.detail).not.toBe(empty.detail);
  expect(lookup.detail).not.toMatch(/timeout|Wallet lookup/i);
});

test('no answer and a hang-up are Ended, and other failures stay Failed', () => {
  expect(callStatusCopy({ callState: 'ended', reason: 'no-answer' })).toEqual({
    title: 'Ended',
    detail: 'No answer.',
  });
  expect(callStatusCopy({ callState: 'ended', reason: 'user' }).title).toBe('Ended');
  expect(callStatusCopy({ callState: 'ended', reason: 'remote-hangup' })).toEqual({
    title: 'Ended',
    detail: 'Call ended.',
  });
  expect(callStatusCopy({ callState: 'ended', reason: 'remote-disconnected' }).title).toBe('Ended');
  expect(callStatusCopy({ callState: 'ended', reason: 'outgoing-failed', message: 'Broadcast failed: dust' }).title).toBe('Failed');
});

test('an ICE note is the failed detail and is not replaced with a generic line', () => {
  const copy = callStatusCopy({
    callState: 'ended',
    reason: 'ice-failed',
    iceNote: "Couldn't connect (no relay available).",
  });
  expect(copy).toEqual({ title: 'Failed', detail: "Couldn't connect (no relay available)." });
});
