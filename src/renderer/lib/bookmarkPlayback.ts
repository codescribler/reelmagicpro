/** Own one bookmark's media listeners; disposing prevents stale auto-advance. */
export function bindBookmarkPlayback(
  video: HTMLVideoElement,
  range: { start: number; end: number },
  onComplete: () => void,
  onError: () => void = () => {},
): () => void {
  let disposed = false;
  let ready = false;
  let completed = false;

  const start = () => {
    if (disposed) return;
    video.currentTime = range.start;
    ready = true;
    video.play().catch(() => { if (!disposed) onError(); });
  };
  const finish = () => {
    if (disposed || !ready || completed || video.seeking || (video.paused && !video.ended)) return;
    if (video.currentTime < range.end) return;
    completed = true;
    video.pause();
    video.currentTime = range.end;
    onComplete();
  };
  const replay = () => {
    if (ready && !completed && video.currentTime >= range.end) video.currentTime = range.start;
  };

  video.pause();
  video.addEventListener('timeupdate', finish);
  video.addEventListener('ended', finish);
  video.addEventListener('play', replay);
  video.addEventListener('loadedmetadata', start, { once: true });
  if (video.readyState >= 1) {
    video.removeEventListener('loadedmetadata', start);
    start();
  }
  return () => {
    disposed = true;
    video.removeEventListener('loadedmetadata', start);
    video.removeEventListener('timeupdate', finish);
    video.removeEventListener('ended', finish);
    video.removeEventListener('play', replay);
    video.pause();
  };
}
