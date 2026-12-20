/** @jest-environment node */
import { createSeenCalls, judgeCall } from './callAuth';

const NOW = 1_733_700_000_000;
const P2PKH_A = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';
const P2WPKH_A = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';
const P2PKH_B = '1NVYv5jmr9JRF3usPZJQmJFJhbQhrPESTP';
const P2WPKH_B = 'be1qa0qwuze2h85zw7nqpsj3ga0z9geyrgwpv7hsk0';

function base(overrides = {}) {
  return {
    kind: 'RING',
    signaturePresent: true,
    signatureValid: true,
    signerAddress: P2PKH_A,
    claimedAddress: P2PKH_A,
    claimedPkx: 'ab',
    claimedPky: 'cd',
    signerPkx: 'ab',
    signerPky: 'cd',
    timestampMs: NOW,
    callId: null,
    expectedCallId: null,
    dialedAddress: null,
    payloadHash: 'hash-be1',
    now: NOW,
    seen: createSeenCalls(),
    ...overrides,
  };
}

const forms = [
  ['1', '1', P2PKH_A, P2PKH_A],
  ['1', 'be1', P2PKH_A, P2WPKH_A],
  ['be1', '1', P2WPKH_A, P2PKH_A],
  ['be1', 'be1', P2WPKH_A, P2WPKH_A.toUpperCase()],
];

test.each(forms)('RING signer %s matches claimed %s', (_signerForm, _claimedForm, signer, claimed) => {
  const decision = judgeCall(base({ signerAddress: signer, claimedAddress: claimed }));
  expect(decision).toEqual({ ok: true, legacy: false, reason: null });
});

test.each(forms)('ANSW signer %s matches dialed %s', (_signerForm, _dialedForm, signer, dialed) => {
  const decision = judgeCall(base({
    kind: 'ANSW',
    signerAddress: signer,
    dialedAddress: dialed,
    callId: 'ringtxid',
    expectedCallId: 'ringtxid',
    payloadHash: `answ-${signer}-${dialed}`,
  }));
  expect(decision.ok).toBe(true);
});

test('a RING or ANSW from a different key is rejected in either address form', () => {
  expect(judgeCall(base({ claimedAddress: P2WPKH_B })).reason).toBe('wrong-signer');
  expect(judgeCall(base({ signerAddress: P2WPKH_A, claimedAddress: P2PKH_B })).reason).toBe('wrong-signer');
  expect(judgeCall(base({
    kind: 'ANSW',
    signerAddress: P2PKH_A,
    dialedAddress: P2WPKH_B,
    callId: 'ringtxid',
    expectedCallId: 'ringtxid',
  })).reason).toBe('wrong-signer');
});
