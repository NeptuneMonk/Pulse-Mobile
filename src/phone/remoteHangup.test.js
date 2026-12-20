import {
  REMOTE_DISCONNECT_GRACE_MS,
  attachRemoteHangupWatch,
  createRemoteHangupWatch,
  isPeerDisconnected,
  isPeerLive,
  isPeerTerminal,
  remoteAudioEnded,
} from './remoteHangup';

function liveSnapshot(extra = {}) {
  return { ice: 'connected', connection: 'connected', tracks: [], ...extra };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

test('peer state helpers distinguish live, disconnected, and terminal', () => {
  expect(isPeerLive('connected', 'connected')).toBe(true);
  expect(isPeerLive('completed', 'connected')).toBe(true);
  expect(isPeerLive('disconnected', 'connected')).toBe(false);
  expect(isPeerDisconnected('disconnected', 'connected')).toBe(true);
  expect(isPeerDisconnected('connected', 'disconnected')).toBe(true);
  expect(isPeerTerminal('failed', 'connected')).toBe(true);
  expect(isPeerTerminal('connected', 'closed')).toBe(true);
  expect(remoteAudioEnded([{ kind: 'audio', readyState: 'ended' }])).toBe(true);
  expect(remoteAudioEnded([{ kind: 'audio', readyState: 'live', enabled: false }])).toBe(false);
  expect(remoteAudioEnded([{ kind: 'video', readyState: 'ended' }])).toBe(false);
});

test('disconnected hangup waits out the grace window when the peer does not recover', () => {
  const onHangup = jest.fn();
  const watch = createRemoteHangupWatch({ onHangup });
  watch.consider(liveSnapshot());
  watch.consider({ ice: 'disconnected', connection: 'disconnected' });
  expect(onHangup).not.toHaveBeenCalled();
  jest.advanceTimersByTime(REMOTE_DISCONNECT_GRACE_MS - 1);
  expect(onHangup).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(onHangup).toHaveBeenCalledTimes(1);
  expect(onHangup).toHaveBeenCalledWith('remote-disconnected');
});

test('a disconnect that returns to connected within the grace window keeps the call', () => {
  const onHangup = jest.fn();
  const watch = createRemoteHangupWatch({ onHangup });
  watch.consider(liveSnapshot());
  watch.consider({ ice: 'disconnected', connection: 'connected' });
  jest.advanceTimersByTime(1500);
  watch.consider({ ice: 'connected', connection: 'connected' });
  jest.advanceTimersByTime(REMOTE_DISCONNECT_GRACE_MS);
  expect(onHangup).not.toHaveBeenCalled();
});

test('a disconnect that returns to completed within the grace window keeps the call', () => {
  const onHangup = jest.fn();
  const watch = createRemoteHangupWatch({ onHangup });
  watch.consider(liveSnapshot());
  watch.consider({ ice: 'disconnected', connection: 'disconnected' });
  jest.advanceTimersByTime(800);
  watch.consider({ ice: 'completed', connection: 'connected' });
  jest.advanceTimersByTime(REMOTE_DISCONNECT_GRACE_MS);
  expect(onHangup).not.toHaveBeenCalled();
});

test('failed and closed hang up immediately after the call was connected', () => {
  const failed = jest.fn();
  const failedWatch = createRemoteHangupWatch({ onHangup: failed });
  failedWatch.consider(liveSnapshot());
  failedWatch.consider({ ice: 'failed', connection: 'failed' });
  expect(failed).toHaveBeenCalledTimes(1);
  expect(failed).toHaveBeenCalledWith('remote-hangup');

  const closed = jest.fn();
  const closedWatch = createRemoteHangupWatch({ onHangup: closed });
  closedWatch.consider(liveSnapshot());
  closedWatch.consider({ ice: 'closed', connection: 'closed' });
  expect(closed).toHaveBeenCalledTimes(1);
  expect(closed).toHaveBeenCalledWith('remote-hangup');
});

test('failed or closed teardown fires once even if more terminal states arrive', () => {
  const onHangup = jest.fn();
  const watch = createRemoteHangupWatch({ onHangup });
  watch.consider(liveSnapshot());
  watch.consider({ ice: 'failed', connection: 'failed' });
  watch.consider({ ice: 'closed', connection: 'closed' });
  watch.consider({ ice: 'disconnected', connection: 'disconnected' });
  jest.advanceTimersByTime(REMOTE_DISCONNECT_GRACE_MS);
  expect(onHangup).toHaveBeenCalledTimes(1);
});

test('dispose cancels a pending disconnect timer and blocks later callbacks', () => {
  const onHangup = jest.fn();
  const watch = createRemoteHangupWatch({ onHangup });
  watch.consider(liveSnapshot());
  watch.consider({ ice: 'disconnected', connection: 'disconnected' });
  watch.dispose();
  jest.advanceTimersByTime(REMOTE_DISCONNECT_GRACE_MS);
  watch.consider({ ice: 'failed', connection: 'failed' });
  expect(onHangup).not.toHaveBeenCalled();
});

test('disconnect before the call connects does not end the call', () => {
  const onHangup = jest.fn();
  const watch = createRemoteHangupWatch({ onHangup });
  watch.consider({ ice: 'checking', connection: 'connecting' });
  watch.consider({ ice: 'disconnected', connection: 'disconnected' });
  jest.advanceTimersByTime(REMOTE_DISCONNECT_GRACE_MS);
  watch.consider({ ice: 'failed', connection: 'failed' });
  expect(onHangup).not.toHaveBeenCalled();
});

test('a stopped remote audio track ends the call, mute and a stopped video track do not', () => {
  const onHangup = jest.fn();
  const watch = createRemoteHangupWatch({ onHangup });
  watch.consider(liveSnapshot({
    tracks: [
      { kind: 'audio', readyState: 'live', enabled: false },
      { kind: 'video', readyState: 'ended' },
    ],
  }));
  expect(onHangup).not.toHaveBeenCalled();
  watch.consider(liveSnapshot({
    tracks: [{ kind: 'audio', readyState: 'ended' }],
  }));
  expect(onHangup).toHaveBeenCalledTimes(1);
  expect(onHangup).toHaveBeenCalledWith('remote-hangup');
});

test('attachRemoteHangupWatch follows peer events and remote audio ended', () => {
  const onHangup = jest.fn();
  const pc = new EventTarget();
  pc.iceConnectionState = 'connected';
  pc.connectionState = 'connected';
  const attached = attachRemoteHangupWatch(pc, { onHangup });

  const audio = new EventTarget();
  audio.kind = 'audio';
  audio.readyState = 'live';
  attached.observeTrack(audio);

  pc.iceConnectionState = 'disconnected';
  pc.connectionState = 'disconnected';
  pc.dispatchEvent(new Event('iceconnectionstatechange'));
  jest.advanceTimersByTime(REMOTE_DISCONNECT_GRACE_MS);
  expect(onHangup).toHaveBeenCalledTimes(1);

  attached.dispose();
  pc.iceConnectionState = 'failed';
  pc.dispatchEvent(new Event('iceconnectionstatechange'));
  expect(onHangup).toHaveBeenCalledTimes(1);
});

test('attachRemoteHangupWatch ends the call when the remote audio track stops', () => {
  const onHangup = jest.fn();
  const pc = new EventTarget();
  pc.iceConnectionState = 'connected';
  pc.connectionState = 'connected';
  const attached = attachRemoteHangupWatch(pc, { onHangup });
  const audio = new EventTarget();
  audio.kind = 'audio';
  audio.readyState = 'live';
  attached.observeTrack(audio);
  audio.readyState = 'ended';
  audio.dispatchEvent(new Event('ended'));
  expect(onHangup).toHaveBeenCalledTimes(1);
  attached.dispose();
});
