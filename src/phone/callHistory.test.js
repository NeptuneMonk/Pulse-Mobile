import { addCallRecord, clearCallHistory, getCallHistory, updateCallOutcome } from './callHistory';

beforeEach(() => clearCallHistory());

test('a record can leave ringing without being marked completed', () => {
  const row = addCallRecord({
    type: 'outgoing',
    contactUrn: 'Ada',
    contactAddress: 'x',
    status: 'ringing',
    network: 'elektron',
  });
  updateCallOutcome(row.id, { duration: 0, status: 'failed' });
  const saved = getCallHistory()[0];
  expect(saved.status).toBe('failed');
  expect(saved.duration).toBe(0);
});
