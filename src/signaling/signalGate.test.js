import {
  HANDLED_TX_TTL_MS,
  dropHandledMemoryCache,
  gateAnswer,
  gateIncoming,
  resetHandledTxsForTests,
} from './signalGate';

const RING = 'dcbff5e33d4453a930b0c581f7344fd1740ffd187996deef040087f17ddd8690';
const ANSW = 'a6a79dae3c6119fc69c9e0b0b515f53a2207cf55a7e35269740763a276079f6c';

beforeEach(() => {
  resetHandledTxsForTests();
});

test('mempool-list then the confirmed address poll opens one alert and one peer connection', () => {
  const alerts = [];
  const peerConnections = [];
  let phase = 'idle';

  function feed(path) {
    const result = gateIncoming(RING, path, phase);
    if (result.deliver) {
      alerts.push(RING);
      peerConnections.push('RTCPeerConnection');
      phase = 'ringing';
    }
    return result;
  }

  const first = feed('mempool-list');
  const second = feed('address-poll');

  expect(first.deliver).toBe(true);
  expect(second.deliver).toBe(false);
  expect(second.reason).toBe('already handled');
  expect(second.firstPath).toBe('mempool-list');
  expect(second.secondPath).toBe('address-poll');
  expect(alerts).toEqual([RING]);
  expect(peerConnections).toHaveLength(1);
});

test('a reload inside 30 minutes does not ring the same tx again', () => {
  expect(gateIncoming(RING, 'mempool-list', 'idle').deliver).toBe(true);
  dropHandledMemoryCache();
  const again = gateIncoming(RING, 'address-poll', 'idle');
  expect(again.deliver).toBe(false);
  expect(again.reason).toBe('already handled');
  expect(again.firstPath).toBe('mempool-list');
});

test('an expired record can ring again', () => {
  const started = Date.now();
  expect(gateIncoming(RING, 'mempool-list', 'idle', started).deliver).toBe(true);
  dropHandledMemoryCache();
  const later = gateIncoming(RING, 'address-poll', 'idle', started + HANDLED_TX_TTL_MS + 1000);
  expect(later.deliver).toBe(true);
});

test('a second RING while ringing, connecting, or active is busy and does not open another connection', () => {
  const first = gateIncoming(RING, 'mempool-list', 'idle');
  expect(first.deliver).toBe(true);
  for (const phase of ['ringing', 'connecting', 'active']) {
    const other = gateIncoming(`other-${phase}`, 'mempool-list', phase);
    expect(other.deliver).toBe(false);
    expect(other.reason).toBe('busy');
  }
});

test('the caller applies one answer and never a second setRemoteDescription', () => {
  const session = { answerApplied: false, remoteDescriptions: 0 };

  function apply(txid, path) {
    const gate = gateAnswer(session, txid, path);
    if (!gate.deliver) return gate;
    session.answerApplied = true;
    session.remoteDescriptions += 1;
    return gate;
  }

  const first = apply(ANSW, 'mempool-list');
  const sameTxConfirmed = apply(ANSW, 'address-poll');
  const laterAnswer = apply('different-answ', 'mempool-list');

  expect(first.deliver).toBe(true);
  expect(sameTxConfirmed.reason).toBe('already handled');
  expect(sameTxConfirmed.secondPath).toBe('address-poll');
  expect(laterAnswer.reason).toBe('answer already applied');
  expect(session.remoteDescriptions).toBe(1);
});
