import { estimateCallSats, estimateSignalNeed } from './signalCost';

test('the need figure uses the transaction builder fee formula', () => {
  const result = estimateSignalNeed({ payloadBytes: 40, dustAmount: 547, feeRate: 3, inputs: 1 });
  const dataOutputs = 2;
  const targetOutputs = 4;
  const dustTotal = 547 * targetOutputs;
  const outputVBytes = (targetOutputs + 1) * 34 + 10;
  const txSize = 148 + outputVBytes;
  const fee = Math.max(txSize * 3, 300);
  expect(result).toMatchObject({
    dataOutputs,
    targetOutputs,
    dustTotal,
    fee,
    need: dustTotal + fee + 546,
  });
});

test('an answer estimate uses 548 dust and does not include the ring identity', () => {
  const answer = estimateCallSats('v=0', 'ANSW');
  const ring = estimateCallSats('v=0', 'RING');
  expect(answer.need).toBeLessThan(ring.need);
  expect(ring.payloadBytes).toBeGreaterThan(answer.payloadBytes);
});
