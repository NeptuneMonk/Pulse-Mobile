import {
  AM_PHASE_GREETING,
  AM_PHASE_RECORDING,
  answeringMachineCopy,
  applyLiveScreeningMute,
  defaultGreetingUrl,
  playOutboundGreeting,
  remainingSeconds,
  replaceOutboundAudioTrack,
  resumeAudioContext,
  silenceLocalMic,
} from './answeringMachine';

function fakePeer(order) {
  const sender = {
    track: { kind: 'audio', enabled: true },
    replaceTrack: jest.fn(async (track) => {
      order.push('replaceTrack');
      sender.track = track;
    }),
  };
  return {
    sender,
    pc: { getSenders: () => [sender] },
  };
}

test('answering machine UI copy is distinct from a live call', () => {
  const connecting = answeringMachineCopy({ callState: 'connecting', phase: 'connecting' });
  expect(connecting.badge).toBe('ANSWERING MACHINE');
  expect(connecting.title).toBe('Connecting');

  const greeting = answeringMachineCopy({
    callState: 'connected',
    phase: AM_PHASE_GREETING,
    liveScreening: false,
  });
  expect(greeting.title).toBe('Playing greeting...');
  expect(greeting.screeningLabel).toBe('Live screening off');

  const recording = answeringMachineCopy({
    callState: 'connected',
    phase: AM_PHASE_RECORDING,
    liveScreening: true,
    screeningAudible: true,
  });
  expect(recording.title).toBe('Caller leaving a voicemail...');
  expect(recording.detail).toBe('Live screening on');
  expect(remainingSeconds(4, 15)).toBe(11);
});

test('greeting destination is attached to the outbound track before playback', async () => {
  const order = [];
  const { pc, sender } = fakePeer(order);
  const outTrack = { kind: 'audio', id: 'greeting-out' };
  const dest = { stream: { getAudioTracks: () => [outTrack] } };
  const ctx = { state: 'running', resume: jest.fn(async () => {}) };

  const result = await playOutboundGreeting({
    pc,
    ctx,
    dest,
    playGreeting: async () => { order.push('playGreeting'); },
    playBeep: async () => { order.push('playBeep'); },
  });

  expect(order).toEqual(['replaceTrack', 'playGreeting', 'playBeep']);
  expect(result.order).toEqual(['replaceTrack', 'playGreeting', 'playBeep']);
  expect(sender.replaceTrack).toHaveBeenCalledWith(outTrack);
  expect(sender.track).toBe(outTrack);
});

test('replaceOutboundAudioTrack prefers the live audio sender', async () => {
  const audioSender = { track: { kind: 'audio' }, replaceTrack: jest.fn(async () => {}) };
  const videoSender = { track: { kind: 'video' }, replaceTrack: jest.fn(async () => {}) };
  const pc = { getSenders: () => [videoSender, audioSender] };
  const outTrack = { kind: 'audio' };
  const result = await replaceOutboundAudioTrack(pc, outTrack);
  expect(result.replaced).toBe(true);
  expect(audioSender.replaceTrack).toHaveBeenCalledWith(outTrack);
  expect(videoSender.replaceTrack).not.toHaveBeenCalled();
});

test('default greeting URL points at the bundled wav asset', () => {
  expect(defaultGreetingUrl('')).toBe('/default-greeting.wav');
  expect(defaultGreetingUrl('/pulse')).toBe('/pulse/default-greeting.wav');
});

test('live screening off mutes remote playback without touching the recorded stream', () => {
  const remoteAudio = { muted: false, volume: 1 };
  const remoteVideo = { muted: false };
  const silent = applyLiveScreeningMute({
    remoteAudio,
    remoteVideo,
    liveScreening: false,
    screeningAudible: true,
  });
  expect(silent.muted).toBe(true);
  expect(remoteAudio.muted).toBe(true);
  expect(remoteAudio.volume).toBe(0);
  expect(remoteVideo.muted).toBe(true);

  const heard = applyLiveScreeningMute({
    remoteAudio,
    remoteVideo,
    liveScreening: true,
    screeningAudible: true,
  });
  expect(heard.hearCaller).toBe(true);
  expect(remoteAudio.muted).toBe(false);
  expect(remoteAudio.volume).toBe(1);

  const mutedScreen = applyLiveScreeningMute({
    remoteAudio,
    remoteVideo,
    liveScreening: true,
    screeningAudible: false,
  });
  expect(mutedScreen.muted).toBe(true);
  expect(remoteAudio.muted).toBe(true);
});

test('local mic is silenced so the caller does not hear the room', () => {
  const track = { enabled: true };
  const stream = { getAudioTracks: () => [track] };
  expect(silenceLocalMic(stream)).toBe(1);
  expect(track.enabled).toBe(false);
});

test('suspended AudioContext is resumed for mobile browsers', async () => {
  const ctx = {
    state: 'suspended',
    resume: jest.fn(async function resume() { this.state = 'running'; }),
  };
  await expect(resumeAudioContext(ctx)).resolves.toBe(true);
  expect(ctx.resume).toHaveBeenCalled();
  expect(ctx.state).toBe('running');
});
