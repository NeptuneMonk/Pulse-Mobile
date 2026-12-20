import { reuseCallMedia } from './mediaPermissions';

function track(kind, extras = {}) {
  return {
    kind,
    readyState: 'live',
    stop: jest.fn(function stop() { this.readyState = 'ended'; }),
    ...extras,
  };
}

function streamOf(tracks) {
  return {
    getTracks: () => tracks,
    getAudioTracks: () => tracks.filter((item) => item.kind === 'audio'),
    getVideoTracks: () => tracks.filter((item) => item.kind === 'video'),
  };
}

beforeEach(() => {
  global.MediaStream = class FakeMediaStream {
    constructor(tracks) { this.tracks = tracks || []; }
    getTracks() { return this.tracks; }
    getAudioTracks() { return this.tracks.filter((item) => item.kind === 'audio'); }
    getVideoTracks() { return this.tracks.filter((item) => item.kind === 'video'); }
  };
});

test('audio glare answer keeps the live microphone and does not stop it', async () => {
  const mic = track('audio');
  const existing = streamOf([mic]);
  const media = await reuseCallMedia(existing, { video: false });
  expect(media.video).toBe(false);
  expect(media.stream.getAudioTracks()).toEqual([mic]);
  expect(mic.stop).not.toHaveBeenCalled();
  expect(mic.readyState).toBe('live');
});

test('video outbound yielding to an audio RING stops only the camera track', async () => {
  const mic = track('audio');
  const cam = track('video');
  const existing = streamOf([mic, cam]);
  const media = await reuseCallMedia(existing, { video: false });
  expect(media.video).toBe(false);
  expect(cam.stop).toHaveBeenCalledTimes(1);
  expect(mic.stop).not.toHaveBeenCalled();
  expect(media.stream.getAudioTracks()[0]).toBe(mic);
  expect(media.stream.getVideoTracks()).toEqual([]);
});

test('audio outbound yielding to a video RING keeps the microphone', async () => {
  const mic = track('audio');
  const cam = track('video');
  const existing = streamOf([mic]);
  navigator.mediaDevices = {
    getUserMedia: jest.fn(async () => streamOf([cam])),
  };
  const media = await reuseCallMedia(existing, { video: true });
  expect(media.video).toBe(true);
  expect(mic.stop).not.toHaveBeenCalled();
  expect(media.stream.getAudioTracks()[0]).toBe(mic);
  expect(media.stream.getVideoTracks()[0]).toBe(cam);
});

test('matching video streams are reused as-is', async () => {
  const mic = track('audio');
  const cam = track('video');
  const existing = streamOf([mic, cam]);
  const media = await reuseCallMedia(existing, { video: true });
  expect(media.stream).toBe(existing);
  expect(media.video).toBe(true);
  expect(mic.stop).not.toHaveBeenCalled();
  expect(cam.stop).not.toHaveBeenCalled();
});
