import { bindBookmarkPlayback } from '../../src/renderer/lib/bookmarkPlayback';

// Only the browser media boundary is simulated; the real controller owns
// seeking, listener lifetimes, pauses, and completion behavior.
class Media extends EventTarget {
  currentTime = 80;
  readyState = 1;
  seeking = false;
  paused = true;
  ended = false;
  play() { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
  pause() { this.paused = true; }
  video() { return this as unknown as HTMLVideoElement; }
  at(time: number, event = 'timeupdate') {
    this.currentTime = time;
    this.dispatchEvent(new Event(event));
  }
}

test('plays the bookmark lead-up and completes exactly once at its end', () => {
  const media = new Media();
  let completed = 0;
  const dispose = bindBookmarkPlayback(media.video(), { start: 10, end: 20 }, () => completed++);
  expect(media.currentTime).toBe(10);
  expect(media.paused).toBe(false);
  media.at(19.9);
  expect(completed).toBe(0);
  media.at(20.1);
  media.at(20.2, 'ended');
  expect(completed).toBe(1);
  expect(media.paused).toBe(true);
  dispose();
});

test('waits for metadata and ignores stale end events during a seek', () => {
  const media = new Media();
  media.readyState = 0;
  let completed = 0;
  const dispose = bindBookmarkPlayback(media.video(), { start: 10, end: 20 }, () => completed++);
  media.dispatchEvent(new Event('timeupdate'));
  expect(completed).toBe(0);
  expect(media.paused).toBe(true);
  media.readyState = 1;
  media.dispatchEvent(new Event('loadedmetadata'));
  expect(media.currentTime).toBe(10);
  expect(media.paused).toBe(false);
  media.seeking = true;
  media.at(80);
  expect(completed).toBe(0);
  media.seeking = false;
  media.at(20);
  expect(completed).toBe(1);
  dispose();
});

test('pausing retains the current bookmark and leaving playback removes pending work', () => {
  const media = new Media();
  let completed = 0;
  const dispose = bindBookmarkPlayback(media.video(), { start: 10, end: 20 }, () => completed++);
  media.pause();
  media.at(20);
  expect(completed).toBe(0);
  dispose();
  media.play();
  media.at(30);
  expect(completed).toBe(0);

  media.readyState = 0;
  const cancelLoading = bindBookmarkPlayback(media.video(), { start: 40, end: 50 }, () => completed++);
  cancelLoading();
  media.readyState = 1;
  media.dispatchEvent(new Event('loadedmetadata'));
  expect(media.currentTime).toBe(30);
  expect(media.paused).toBe(true);
});

test('physical end of the video also completes the final bookmark', () => {
  const media = new Media();
  let completed = 0;
  const dispose = bindBookmarkPlayback(media.video(), { start: 110, end: 120 }, () => completed++);
  media.paused = true;
  media.ended = true;
  media.at(120, 'ended');
  expect(completed).toBe(1);
  dispose();
});
