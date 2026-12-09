import { ICE_GATHER_CAP_MS, waitForIceGathering } from './iceGather';

function fakePc(state = 'gathering') {
  const listeners = {};
  return {
    iceGatheringState: state,
    addEventListener(name, fn) {
      listeners[name] = listeners[name] || [];
      listeners[name].push(fn);
    },
    removeEventListener(name, fn) {
      listeners[name] = (listeners[name] || []).filter((item) => item !== fn);
    },
    emit(name, event) {
      (listeners[name] || []).forEach((fn) => fn(event));
    },
  };
}

test('the gather cap is 10 seconds', () => {
  expect(ICE_GATHER_CAP_MS).toBe(10000);
});

test('a relay candidate ends the wait before the cap', async () => {
  const pc = fakePc();
  const pending = waitForIceGathering(pc, 5000);
  pc.emit('icecandidate', { candidate: { type: 'host' } });
  pc.emit('icecandidate', { candidate: { type: 'srflx' } });
  pc.emit('icecandidate', { candidate: { type: 'relay' } });
  const report = await pending;
  expect(report.reason).toBe('relay');
  expect(report.counts).toEqual({ host: 1, srflx: 1, relay: 1 });
  expect(report.elapsedMs).toBeLessThan(1000);
});

test('gathering complete sends without a relay', async () => {
  const pc = fakePc();
  const pending = waitForIceGathering(pc, 5000);
  pc.emit('icecandidate', { candidate: { type: 'host' } });
  pc.iceGatheringState = 'complete';
  pc.emit('icegatheringstatechange');
  const report = await pending;
  expect(report.reason).toBe('complete');
  expect(report.counts.relay).toBeUndefined();
});

test('the cap sends the candidates gathered so far', async () => {
  const pc = fakePc();
  const pending = waitForIceGathering(pc, 30);
  pc.emit('icecandidate', { candidate: { type: 'host' } });
  const report = await pending;
  expect(report.reason).toBe('cap');
  expect(report.counts).toEqual({ host: 1 });
  expect(report.gathering).toBe('gathering');
});
