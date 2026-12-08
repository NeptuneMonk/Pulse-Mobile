import { callerStartIsCurrent, clearedCallerUi, nextCallerGeneration } from './callerUi';

test('ending a call clears the dialer waiting state', () => {
  const cleared = clearedCallerUi();
  expect(cleared.calling).toBe(false);
  expect(cleared.callState).toBe('idle');
  expect(cleared.selectedContact).toBeNull();
  expect(cleared.recipientSettings).toBeNull();
});

test('cancel before the call screen opens drops the delayed start', () => {
  const started = nextCallerGeneration(0);
  const cancelled = nextCallerGeneration(started);
  expect(callerStartIsCurrent(started, started)).toBe(true);
  expect(callerStartIsCurrent(started, cancelled)).toBe(false);
});
