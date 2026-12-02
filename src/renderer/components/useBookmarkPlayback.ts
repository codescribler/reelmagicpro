import { useEffect } from 'react';
import type { RefObject } from 'react';
import { useProjectStore } from '../state/projectStore';
import { bookmarkRange } from '../state/bookmarkPlayback';
import { bindBookmarkPlayback } from '../lib/bookmarkPlayback';

export function useBookmarkPlayback(videoRef: RefObject<HTMLVideoElement>) {
  const project = useProjectStore(s => s.project);
  const mode = useProjectStore(s => s.previewMode);
  const range = bookmarkRange(project, mode);
  useEffect(() => {
    if (mode.kind !== 'bookmarks') return;
    const stop = () => {
      const state = useProjectStore.getState();
      state.viewSource();
      state.requestPause();
    };
    if (!range) { stop(); return; }
    const video = videoRef.current;
    if (!video) return;
    return bindBookmarkPlayback(video, range,
      () => useProjectStore.getState().advanceBookmark(range.id), stop);
  }, [mode, range?.id, range?.start, range?.end, videoRef]);
  return range;
}
