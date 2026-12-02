import { PlaybackIntent } from '../../src/renderer/state/playbackIntent';

test('a paused scrub, including the source end, cannot advance a presentation', () => {
  const intent = new PlaybackIntent();
  expect(intent.canAdvance({ paused: true, ended: true, seeking: false })).toBe(false);
  // A stale play event queued before an explicit pause must not arm playback.
  intent.onPlay(true);
  expect(intent.canAdvance({ paused: true, ended: true, seeking: false })).toBe(false);
});

test('natural source end advances once even though the media element pauses', () => {
  const intent = new PlaybackIntent();
  intent.onPlay(false);
  intent.onPause(true);
  expect(intent.canAdvance({ paused: true, ended: true, seeking: false })).toBe(true);
  intent.stop();
  expect(intent.canAdvance({ paused: true, ended: true, seeking: false })).toBe(false);
});

test('pausing and seeking never trigger a stage change while normal playback can', () => {
  const intent = new PlaybackIntent();
  intent.onPlay(false);
  expect(intent.canAdvance({ paused: false, ended: false, seeking: true })).toBe(false);
  expect(intent.canAdvance({ paused: false, ended: false, seeking: false })).toBe(true);
  intent.onPause(false);
  expect(intent.canAdvance({ paused: true, ended: false, seeking: false })).toBe(false);
});
