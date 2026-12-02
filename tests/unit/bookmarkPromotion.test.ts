import { useProjectStore } from '../../src/renderer/state/projectStore';
import { promoteHighlightedBookmarkForShortcut } from '../../src/renderer/state/bookmarkShortcuts';
import { parseAndClampProject } from '../../src/main/project/schema';
import { serializeProject } from '../../src/main/project/io';

const source = { path: 'game.mp4', duration: 120, width: 1920, height: 1080, fps: 30 };

beforeEach(() => {
  useProjectStore.getState().setProject(parseAndClampProject({
    version: 2, sources: [{ ...source, id: 's1' }, { ...source, id: 's2', width: 1280, height: 720 }],
    clips: [], sequence: [], bookmarks: [
      { id: 'b1', time: 20, label: 'Great pass', createdAt: 1, playerId: 'alex', playerName: 'Alex', starred: true },
      { id: 'b2', time: 119, createdAt: 2, sourceId: 's2' },
      { id: 'b0', time: 2, createdAt: 3 },
    ],
  }).project);
});

test('promotion creates a named editable clip and retains the bookmark and ongoing playback', () => {
  const st = useProjectStore.getState();
  st.playBookmarks(['b1', 'b0']);
  const mode = useProjectStore.getState().previewMode;
  const token = useProjectStore.getState().clipCreatedToken;
  const id = st.promoteBookmarkToClip('b1');
  const state = useProjectStore.getState();
  expect(id).toBeTruthy();
  expect(state.project!.clips).toEqual([{
    id, name: 'Great pass', in: 15, out: 30, speed: 1, sourceId: 's1',
    zoom: { x: 0, y: 0, width: 1920, height: 1080 }, focusMarkers: [],
  }]);
  expect(state.project!.bookmarks).toHaveLength(3);
  expect(state.project!.bookmarks[0]).toMatchObject({ starred: true, playerId: 'alex', promotedClipId: id });
  expect(state.previewMode).toBe(mode);
  expect(state.selectedClipId).toBeNull();
  expect(state.dirty).toBe(true);
  expect(state.clipCreatedToken).toBe(token + 1);
});

test('promotion uses the bookmark source and clamps the clip to that video', () => {
  const st = useProjectStore.getState();
  const id = st.promoteBookmarkToClip('b2');
  expect(useProjectStore.getState().project!.clips[0]).toMatchObject({
    id, in: 114, out: 120, sourceId: 's2', zoom: { x: 0, y: 0, width: 1280, height: 720 },
  });
  st.promoteBookmarkToClip('b0');
  expect(useProjectStore.getState().project!.clips[1]).toMatchObject({ in: 0, out: 12 });
});

test('repeated promotion reuses its clip, and a deleted clip can be created again', () => {
  const st = useProjectStore.getState();
  const id = st.promoteBookmarkToClip('b1');
  st.markClean();
  expect(st.promoteBookmarkToClip('b1')).toBe(id);
  expect(useProjectStore.getState().project!.clips).toHaveLength(1);
  expect(useProjectStore.getState().dirty).toBe(false);
  st.deleteClip(id!);
  const replacement = st.promoteBookmarkToClip('b1');
  expect(replacement).not.toBe(id);
  expect(useProjectStore.getState().project!.clips).toHaveLength(1);
  expect(useProjectStore.getState().project!.bookmarks[0]!.promotedClipId).toBe(replacement);
});

test('missing bookmarks do not change the project', () => {
  const st = useProjectStore.getState();
  expect(st.promoteBookmarkToClip('missing')).toBeNull();
  expect(useProjectStore.getState().project).toBe(st.project);
  expect(useProjectStore.getState().dirty).toBe(false);
});

test.each([false, true])('promotion links survive saving and reopening, multiple sources: %s', multi => {
  const st = useProjectStore.getState();
  st.setProject(parseAndClampProject({
    version: multi ? 2 : 1, sourceVideo: source,
    ...(multi ? { sources: [{ ...source, id: 's1' }, { ...source, id: 's2' }] } : {}),
    clips: [], sequence: [], bookmarks: [{ id: 'b1', time: 20, createdAt: 1, playerName: 'Alex' }],
  }).project);
  const id = st.promoteBookmarkToClip('b1');
  const reopened = parseAndClampProject(JSON.parse(JSON.stringify(serializeProject(useProjectStore.getState().project!)))).project;
  expect(reopened.bookmarks[0]!.promotedClipId).toBe(id);
  expect(reopened.clips[0]).toMatchObject({ id, name: 'Alex 0:20.0', in: 15, out: 30 });
  if (!multi) expect(reopened.clips[0]!.sourceId).toBeUndefined();
  st.setProject(reopened);
  expect(st.promoteBookmarkToClip('b1')).toBe(id);
  expect(useProjectStore.getState().project!.clips).toHaveLength(1);
});

test.each(['c', 'C'])('%s promotes the highlighted bookmark', key => {
  useProjectStore.getState().setHighlightedBookmark('b1');
  const id = promoteHighlightedBookmarkForShortcut({ key });
  expect(id).toBeTruthy();
  expect(useProjectStore.getState().project!.bookmarks[0]!.promotedClipId).toBe(id);
});

test('the currently playing bookmark wins over a highlight from the previous render', () => {
  const st = useProjectStore.getState();
  st.setHighlightedBookmark('b0');
  st.playBookmarks(['b1']);
  const id = promoteHighlightedBookmarkForShortcut({ key: 'c' });
  expect(useProjectStore.getState().project!.bookmarks[0]!.promotedClipId).toBe(id);
  expect(useProjectStore.getState().project!.bookmarks[2]!.promotedClipId).toBeUndefined();
});

test.each([
  { key: 'x' }, { key: 'c', repeat: true }, { key: 'c', ctrlKey: true },
  { key: 'c', altKey: true }, { key: 'c', metaKey: true }, { key: 'c', isComposing: true },
])('unrelated or modified shortcut %j does not promote', event => {
  useProjectStore.getState().setHighlightedBookmark('b1');
  expect(promoteHighlightedBookmarkForShortcut(event)).toBeNull();
  expect(useProjectStore.getState().dirty).toBe(false);
});

test('C outside the visible bookmark list does not promote a hidden selection', () => {
  const st = useProjectStore.getState();
  st.setBookmarkPlaybackStart('b1');
  expect(promoteHighlightedBookmarkForShortcut({ key: 'c' })).toBeNull();
  st.setHighlightedBookmark('b1');
  st.setProject(st.project);
  expect(useProjectStore.getState().highlightedBookmarkId).toBeNull();
});
