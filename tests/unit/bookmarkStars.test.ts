import { useProjectStore } from '../../src/renderer/state/projectStore';
import { togglePlayingBookmarkStar } from '../../src/renderer/state/bookmarkShortcuts';
import { parseAndClampProject } from '../../src/main/project/schema';
import { serializeProject } from '../../src/main/project/io';

const source = { path: 'game.mp4', duration: 120, width: 1920, height: 1080, fps: 30 };
const bookmarks = [
  { id: 'b1', time: 20, createdAt: 1, playerId: 'alex' },
  { id: 'b2', time: 21, createdAt: 2, playerId: 'alex' },
];

beforeEach(() => {
  useProjectStore.getState().setProject(parseAndClampProject({
    version: 1, sourceVideo: source, clips: [], sequence: [], bookmarks,
  }).project);
});

test('1 toggles a star on the current playlist item without interrupting playback', () => {
  useProjectStore.getState().playBookmarks(['b1', 'b2']);
  const mode = useProjectStore.getState().previewMode;
  expect(togglePlayingBookmarkStar({ key: '1' })).toBe(true);
  expect(useProjectStore.getState().project!.bookmarks).toEqual([
    { ...bookmarks[0], starred: true }, bookmarks[1],
  ]);
  expect(useProjectStore.getState().dirty).toBe(true);
  expect(useProjectStore.getState().previewMode).toBe(mode);
  expect(togglePlayingBookmarkStar({ key: '1' })).toBe(false);
  expect(useProjectStore.getState().project!.bookmarks[0]!.starred).toBe(false);

  useProjectStore.getState().advanceBookmark('b1');
  expect(togglePlayingBookmarkStar({ key: '1' })).toBe(true);
  expect(useProjectStore.getState().project!.bookmarks[1]!.starred).toBe(true);
});

test.each([
  { key: '2' }, { key: '1', repeat: true }, { key: '1', ctrlKey: true },
  { key: '1', altKey: true }, { key: '1', metaKey: true }, { key: '1', isComposing: true },
])('unrelated or modified shortcut %j does not change stars', event => {
  useProjectStore.getState().playBookmarks(['b1']);
  expect(togglePlayingBookmarkStar(event)).toBeNull();
  expect(useProjectStore.getState().dirty).toBe(false);
  expect(useProjectStore.getState().project!.bookmarks).toEqual(bookmarks);
});

test('1 has no effect when no bookmark playlist is active', () => {
  expect(togglePlayingBookmarkStar({ key: '1' })).toBeNull();
  expect(useProjectStore.getState().dirty).toBe(false);
});

test.each([false, true])('bookmark stars survive saving and reopening, multiple sources: %s', multi => {
  const project = parseAndClampProject({
    version: multi ? 2 : 1, sourceVideo: source,
    ...(multi ? { sources: [{ ...source, id: 's1' }, { ...source, id: 's2' }] } : {}),
    clips: [], sequence: [],
    bookmarks: [{ ...bookmarks[0], starred: true, ...(multi ? { sourceId: 's2' } : {}) }, bookmarks[1]],
  }).project;
  const reopened = parseAndClampProject(JSON.parse(JSON.stringify(serializeProject(project)))).project;
  expect(reopened.bookmarks[0]!.starred).toBe(true);
  expect(reopened.bookmarks[1]!.starred).toBeUndefined();
});
