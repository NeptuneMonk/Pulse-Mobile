import { VIDEO_MAX_BITRATE, VIDEO_MAX_FRAMERATE, applyVideoCap } from './videoCap';

test('the outbound video cap is 400 kbps at 15 fps', () => {
  expect(VIDEO_MAX_BITRATE).toBe(400000);
  expect(VIDEO_MAX_FRAMERATE).toBe(15);
  const next = applyVideoCap({ encodings: [{ maxBitrate: 2500000 }] });
  expect(next.encodings[0].maxBitrate).toBe(400000);
  expect(next.encodings[0].maxFramerate).toBe(15);
  expect(next.degradationPreference).toBe('balanced');
});

test('a sender with no encodings yet still gets the cap', () => {
  const next = applyVideoCap({});
  expect(next.encodings).toHaveLength(1);
  expect(next.encodings[0].maxBitrate).toBe(400000);
});
