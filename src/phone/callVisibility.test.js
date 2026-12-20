import {
  LEFT_SCREEN_WARNING,
  callConnectionIsLive,
  nextLeftScreenWarning,
} from './callVisibility';

test('a connected or completed peer counts as a live call', () => {
  expect(callConnectionIsLive({ callState: 'connected', connectionState: 'connected' })).toBe(true);
  expect(callConnectionIsLive({ callState: 'connecting', iceConnectionState: 'completed' })).toBe(true);
  expect(callConnectionIsLive({ callState: 'connected', connectionState: 'disconnected' })).toBe(false);
  expect(LEFT_SCREEN_WARNING).toMatch(/You left this screen/);
});

test('returning to a live connected call clears the left-screen warning', () => {
  const hidden = nextLeftScreenWarning({
    pageVisible: false,
    hiddenDuringCall: false,
    callState: 'connected',
    connectionState: 'connected',
  });
  expect(hidden.hiddenDuringCall).toBe(true);
  expect(hidden.showWarning).toBe(false);

  const back = nextLeftScreenWarning({
    pageVisible: true,
    hiddenDuringCall: true,
    callState: 'connected',
    connectionState: 'connected',
    iceConnectionState: 'completed',
    currentlyShowing: true,
  });
  expect(back.showWarning).toBe(false);
  expect(back.hiddenDuringCall).toBe(false);
});

test('a degraded call keeps the warning until the peer is connected again', () => {
  const dropped = nextLeftScreenWarning({
    pageVisible: true,
    hiddenDuringCall: true,
    callState: 'connected',
    connectionState: 'disconnected',
    iceConnectionState: 'disconnected',
  });
  expect(dropped.showWarning).toBe(true);

  const recovered = nextLeftScreenWarning({
    pageVisible: true,
    hiddenDuringCall: true,
    callState: 'connected',
    connectionState: 'connected',
    currentlyShowing: true,
  });
  expect(recovered.showWarning).toBe(false);
});
