import { useProjectStore } from './projectStore';

type StarShortcutEvent = Pick<KeyboardEvent, 'key'> & Partial<Pick<KeyboardEvent,
  'repeat' | 'ctrlKey' | 'altKey' | 'metaKey' | 'isComposing'>>;

/** Return the new star state, or null when the shortcut does not apply. */
export function togglePlayingBookmarkStar(event: StarShortcutEvent): boolean | null {
  if (event.key !== '1' || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return null;
  const state = useProjectStore.getState();
  const mode = state.previewMode;
  if (mode.kind !== 'bookmarks') return null;
  const bookmark = state.project?.bookmarks.find(b => b.id === mode.bookmarkIds[mode.index]);
  if (!bookmark) return null;
  const starred = !bookmark.starred;
  state.updateBookmark(bookmark.id, { starred });
  return starred;
}

/** C promotes only while a bookmark is highlighted in the visible list. */
export function promoteHighlightedBookmarkForShortcut(event: StarShortcutEvent): string | null {
  if (event.key.toLowerCase() !== 'c' || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return null;
  const state = useProjectStore.getState();
  if (!state.highlightedBookmarkId) return null;
  const mode = state.previewMode;
  const id = mode.kind === 'bookmarks' ? mode.bookmarkIds[mode.index] : state.highlightedBookmarkId;
  const bookmark = state.project?.bookmarks.find(b => b.id === id);
  if (!bookmark || (bookmark.sourceId ?? state.project?.sources[0]?.id) !== state.activeSourceId) return null;
  return state.promoteBookmarkToClip(bookmark.id);
}
