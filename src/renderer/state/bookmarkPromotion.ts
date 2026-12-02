import type { Clip } from '../../shared/types';
import type { State } from './projectStore';
import { bookmarkRange, BOOKMARK_PLAYBACK_BEFORE_SECONDS } from './bookmarkPlayback';

export interface BookmarkPromotionActions {
  highlightedBookmarkId: string | null;
  setHighlightedBookmark: (id: string | null) => void;
  promoteBookmarkToClip: (id: string) => string | null;
}

export function bookmarkPromotionActions(
  set: (patch: Partial<State>) => void,
  get: () => State,
): BookmarkPromotionActions {
  return {
    highlightedBookmarkId: null,
    setHighlightedBookmark: id => {
      const state = get();
      const next = id && state.project?.bookmarks.some(b => b.id === id) ? id : null;
      if (next !== state.highlightedBookmarkId) set({ highlightedBookmarkId: next });
    },
    promoteBookmarkToClip: id => {
      const state = get();
      const project = state.project;
      const bookmark = project?.bookmarks.find(b => b.id === id);
      if (!project || !bookmark) return null;
      if (bookmark.promotedClipId && project.clips.some(c => c.id === bookmark.promotedClipId)) return bookmark.promotedClipId;
      const source = project.sources.find(s => s.id === (bookmark.sourceId ?? project.sources[0]?.id));
      if (!source) return null;
      const mode = state.previewMode;
      const rewindSeconds = mode.kind === 'bookmarks' && mode.bookmarkIds[mode.index] === id
        ? mode.rewindSeconds : BOOKMARK_PLAYBACK_BEFORE_SECONDS;
      const range = bookmarkRange(project, {
        kind: 'bookmarks', sourceId: source.id, bookmarkIds: [id], index: 0, rewindSeconds,
      });
      if (!range) return null;
      const time = `${Math.floor(bookmark.time / 60)}:${(bookmark.time % 60).toFixed(1).padStart(4, '0')}`;
      const clip: Clip = {
        id: `clip_${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`,
        name: bookmark.label?.trim() || `${bookmark.playerName?.trim() || 'Bookmark'} ${time}`,
        in: range.start, out: range.end, speed: 1,
        zoom: { x: 0, y: 0, width: source.width, height: source.height }, focusMarkers: [],
        ...(project.sources.length > 1 ? { sourceId: source.id } : {}),
      };
      set({
        project: { ...project, clips: [...project.clips, clip],
          bookmarks: project.bookmarks.map(b => b.id === id ? { ...b, promotedClipId: clip.id } : b) },
        dirty: true, clipCreatedToken: state.clipCreatedToken + 1,
      });
      return clip.id;
    },
  };
}
