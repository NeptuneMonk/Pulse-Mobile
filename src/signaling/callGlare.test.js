/** @jest-environment node */
import {
  abandonOutboundAttempt,
  addressesBelongToPeer,
  compareCanonicalAddressKeys,
  decideIncomingRing,
  glareAnswerMediaPlan,
  glareRole,
  ringPeerAddresses,
} from './callGlare';
import { addressHash160 } from './addressFormat';

const P2PKH_A = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';
const P2WPKH_A = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';
const P2PKH_B = '1NVYv5jmr9JRF3usPZJQmJFJhbQhrPESTP';
const P2WPKH_B = 'be1qa0qwuze2h85zw7nqpsj3ga0z9geyrgwpv7hsk0';
const P2PKH_C = '1BCwRkTsYzK5aNK4sdF7Bpti3PhrkPtLc4';

function higherPeer() {
  const cmp = addressHash160(P2PKH_A).compare(addressHash160(P2PKH_B));
  return cmp > 0
    ? { high1: P2PKH_A, highBe: P2WPKH_A, low1: P2PKH_B, lowBe: P2WPKH_B }
    : { high1: P2PKH_B, highBe: P2WPKH_B, low1: P2PKH_A, lowBe: P2WPKH_A };
}

test('hash160 order is independent of 1 and be1q address form', () => {
  expect(compareCanonicalAddressKeys(P2PKH_A, P2WPKH_A)).toBe(0);
  expect(compareCanonicalAddressKeys(P2WPKH_A, P2PKH_A)).toBe(0);
  const ab = compareCanonicalAddressKeys(P2PKH_A, P2PKH_B);
  expect(ab).toBe(compareCanonicalAddressKeys(P2WPKH_A, P2PKH_B));
  expect(ab).toBe(compareCanonicalAddressKeys(P2PKH_A, P2WPKH_B));
  expect(ab).toBe(compareCanonicalAddressKeys(P2WPKH_A, P2WPKH_B.toUpperCase()));
  expect(ab).toBe(-compareCanonicalAddressKeys(P2PKH_B, P2PKH_A));
});

test('the higher hash yields and the lower hash stays caller', () => {
  const { high1, highBe, low1, lowBe } = higherPeer();
  expect(glareRole(high1, low1)).toBe('yield');
  expect(glareRole(low1, high1)).toBe('keep');
  expect(glareRole(highBe, lowBe)).toBe('yield');
  expect(glareRole(low1, highBe)).toBe('keep');
  expect(glareRole(highBe, low1)).toBe('yield');
});

test('the tie-breaker is antisymmetric across mixed address forms', () => {
  const pairs = [
    [P2PKH_A, P2PKH_B],
    [P2PKH_A, P2WPKH_B],
    [P2WPKH_A, P2PKH_B],
    [P2WPKH_A, P2WPKH_B],
  ];
  for (const [left, right] of pairs) {
    const leftRole = glareRole(left, right);
    const rightRole = glareRole(right, left);
    expect([leftRole, rightRole].sort()).toEqual(['keep', 'yield']);
  }
});

test('self-call keys do not yield to themselves', () => {
  expect(glareRole(P2PKH_A, P2PKH_A)).toBe('self');
  expect(glareRole(P2PKH_A, P2WPKH_A)).toBe('self');
  expect(glareRole(P2WPKH_A, P2PKH_A)).toBe('self');
});

test('a RING matches the dialed peer across 1 and be1q forms', () => {
  const fromRing = ringPeerAddresses({
    callerAddress: P2WPKH_B,
    from: '1ChangeAddressNotThePeer1111111111',
    inputAddresses: ['1ChangeAddressNotThePeer1111111111'],
  });
  expect(addressesBelongToPeer(fromRing, P2PKH_B)).toBe(true);
  expect(addressesBelongToPeer([P2PKH_B], P2WPKH_B)).toBe(true);
  expect(addressesBelongToPeer([P2PKH_C], P2PKH_B)).toBe(false);
});

test('yielding peer auto-answers and winning peer keeps the outbound call', () => {
  const { high1, low1, highBe, lowBe } = higherPeer();

  const yielder = decideIncomingRing({
    busy: true,
    glareWindow: true,
    myAddress: high1,
    outboundPeerAddress: lowBe,
    callerAddresses: [low1],
  });
  const winner = decideIncomingRing({
    busy: true,
    glareWindow: true,
    myAddress: lowBe,
    outboundPeerAddress: high1,
    callerAddresses: [highBe],
  });

  expect(yielder).toMatchObject({ action: 'glare-yield', role: 'yield' });
  expect(winner).toMatchObject({ action: 'glare-keep', role: 'keep' });
});

test('a third-party RING while dialing someone else stays busy', () => {
  const decision = decideIncomingRing({
    busy: true,
    glareWindow: true,
    myAddress: P2PKH_A,
    outboundPeerAddress: P2PKH_B,
    callerAddresses: [P2PKH_C],
  });
  expect(decision).toEqual({ action: 'busy', reason: 'third-party' });
});

test('a connected or incoming session still treats RING as busy', () => {
  expect(decideIncomingRing({
    busy: true,
    glareWindow: false,
    myAddress: P2PKH_A,
    outboundPeerAddress: P2PKH_B,
    callerAddresses: [P2PKH_B],
  })).toEqual({ action: 'busy', reason: 'busy' });
});

test('an idle phone still delivers the RING', () => {
  expect(decideIncomingRing({
    busy: false,
    glareWindow: false,
    myAddress: P2PKH_A,
    callerAddresses: [P2PKH_B],
  })).toEqual({ action: 'deliver', reason: 'idle' });
});

test('audio and video glare answers reuse live tracks and follow the incoming SDP', () => {
  expect(glareAnswerMediaPlan({
    localHasAudio: true,
    localHasVideo: false,
    incomingVideo: false,
  })).toEqual({
    reuseAudio: true,
    reuseVideo: false,
    acquireAudio: false,
    acquireVideo: false,
    stopVideo: false,
    answerVideo: false,
  });

  expect(glareAnswerMediaPlan({
    localHasAudio: true,
    localHasVideo: true,
    incomingVideo: false,
  })).toMatchObject({
    reuseAudio: true,
    stopVideo: true,
    acquireVideo: false,
    answerVideo: false,
  });

  expect(glareAnswerMediaPlan({
    localHasAudio: true,
    localHasVideo: false,
    incomingVideo: true,
  })).toMatchObject({
    reuseAudio: true,
    acquireVideo: true,
    reuseVideo: false,
    answerVideo: true,
  });

  expect(glareAnswerMediaPlan({
    localHasAudio: true,
    localHasVideo: true,
    incomingVideo: true,
  })).toMatchObject({
    reuseAudio: true,
    reuseVideo: true,
    acquireVideo: false,
    stopVideo: false,
    answerVideo: true,
  });
});

test('abandoning the outbound attempt clears timers and the peer connection without stopping media', () => {
  jest.useFakeTimers();
  const closed = { close: jest.fn(), onconnectionstatechange: () => {}, oniceconnectionstatechange: () => {}, ontrack: () => {} };
  const monitor = { disconnect: jest.fn() };
  const stopped = [];
  const localStream = {
    getTracks: () => [{ stop: () => stopped.push('track') }],
  };
  const fired = [];
  const session = {
    generation: 1,
    timers: [setTimeout(() => fired.push('ice'), 5000)],
    noAnswerTimer: setTimeout(() => fired.push('no-answer'), 5000),
    monitor,
    pc: closed,
    localStream,
    answerApplied: true,
    connecting: true,
    wasConnected: false,
  };

  abandonOutboundAttempt(session);
  jest.runOnlyPendingTimers();

  expect(session.generation).toBe(2);
  expect(session.timers).toEqual([]);
  expect(session.noAnswerTimer).toBeNull();
  expect(monitor.disconnect).toHaveBeenCalledTimes(1);
  expect(closed.close).toHaveBeenCalledTimes(1);
  expect(session.pc).toBeNull();
  expect(session.monitor).toBeNull();
  expect(session.answerApplied).toBe(false);
  expect(session.connecting).toBe(false);
  expect(session.localStream).toBe(localStream);
  expect(stopped).toEqual([]);
  expect(fired).toEqual([]);
  jest.useRealTimers();
});
