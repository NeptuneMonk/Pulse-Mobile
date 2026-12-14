import { describeSignal } from './signalLevel';

test('signal words follow the balance and a lookup error is not empty', () => {
  expect(describeSignal(null, '').level).toBe('unknown');
  expect(describeSignal(null, 'Wallet lookup failed (network): down').level).toBe('unknown');
  expect(describeSignal(0, '').level).toBe('empty');
  expect(describeSignal(1, '').level).toBe('low');
  expect(describeSignal(1e15, '').level).toBe('ready');
  expect(describeSignal(0, '').label).toBe('Signal: empty');
  expect(describeSignal(1e15, '').label).toBe('Signal: ready');
});
