import type { Project } from '../../shared/types';
import type { State } from './projectStore';

export const BOOKMARK_PLAYBACK_BEFORE_SECONDS = 5;
export const BOOKMARK_PLAYBACK_AFTER_SECONDS = 10;

export interface BookmarkPreviewMode {
  kind: 'bookmarks';
  sourceId: string;
  bookmarkIds: string[];
  index: number;
  rewindSeconds: number;
}

export function bookmarkRange(project: Project | null, mode: State['previewMode']) {
  if (!project || mode.kind !== 'bookmarks') return null;
  const id = mode.bookmarkIds[mode.index];
  const bookmark = project.bookmarks.find(b => b.id === id);
  const source = project.sources.find(s => s.id === mode.sourceId);
  if (!bookmark || !source || (bookmark.sourceId ?? project.sources[0]?.id) !== source.id) return null;
  const end = Math.max(0, Math.min(source.duration, bookmark.time + BOOKMARK_PLAYBACK_AFTER_SECONDS));
  const start = Math.max(0, Math.min(source.duration, bookmark.time - mode.rewindSeconds));
  return end > start ? { id: bookmark.id, start, end } : null;
}

export interface BookmarkPlaybackActions {
  bookmarkPlaybackStartId: string | null;
  setBookmarkPlaybackStart: (id: string) => void;
  playBookmarks: (ids: string[], rewindSeconds?: number, startId?: string | null) => void;
  advanceBookmark: (expectedId: string) => void;
}

export function bookmarkPlaybackActions(
  set: (patch: Partial<State>) => void,
  get: () => State,
): BookmarkPlaybackActions {
  return {
    bookmarkPlaybackStartId: null,
    setBookmarkPlaybackStart: id => {
      if (get().project?.bookmarks.some(b => b.id === id)) set({ bookmarkPlaybackStartId: id });
    },
    playBookmarks: (ids, rewindSeconds = BOOKMARK_PLAYBACK_BEFORE_SECONDS, startId) => {
      const state = get();
      if (!state.project || !state.activeSourceId || !Number.isFinite(rewindSeconds) || rewindSeconds <= 0) return;
      const startIndex = Math.max(0, ids.indexOf(startId ?? state.bookmarkPlaybackStartId ?? ''));
      const mode: BookmarkPreviewMode = {
        kind: 'bookmarks', sourceId: state.activeSourceId,
        bookmarkIds: ids.slice(startIndex), index: 0, rewindSeconds,
      };
      mode.bookmarkIds = mode.bookmarkIds.filter((_, index) => bookmarkRange(state.project, { ...mode, index }));
      if (!mode.bookmarkIds.length) return;
      set({ previewMode: mode, bookmarkPlaybackStartId: mode.bookmarkIds[0]!,
        selectedClipId: null, sequenceEditContext: null, marking: null });
    },
    advanceBookmark: expectedId => {
      const state = get();
      const mode = state.previewMode;
      if (mode.kind !== 'bookmarks' || mode.bookmarkIds[mode.index] !== expectedId) return;
      for (let index = mode.index + 1; index < mode.bookmarkIds.length; index++) {
        const next = { ...mode, index };
        if (bookmarkRange(state.project, next)) {
          set({ previewMode: next, bookmarkPlaybackStartId: next.bookmarkIds[index]! });
          return;
        }
      }
      set({ previewMode: { kind: 'source' }, pauseRequest: { token: (state.pauseRequest?.token ?? 0) + 1 } });
    },
  };
}
