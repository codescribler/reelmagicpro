import { useProjectStore } from '../../src/renderer/state/projectStore';
import { parseAndClampProject } from '../../src/main/project/schema';
import { bookmarkRange } from '../../src/renderer/state/bookmarkPlayback';

beforeEach(() => {
  useProjectStore.getState().setProject(parseAndClampProject({
    version: 2,
    sources: ['s1', 's2'].map(id => ({ id, path: `${id}.mp4`, duration: 120, width: 1920, height: 1080, fps: 30 })),
    clips: [], sequence: [],
    bookmarks: [
      { id: 'b1', time: 4, createdAt: 1, playerId: 'alex' },
      { id: 'b2', time: 20, createdAt: 2, playerId: 'alex' },
      { id: 'b3', time: 119, createdAt: 3, playerId: 'alex' },
      { id: 'other', time: 40, createdAt: 4, sourceId: 's2' },
      { id: 'zero', time: 0, createdAt: 5 },
    ],
  }).project);
});

test('Play all follows the requested list and skips missing and other-source bookmarks', () => {
  useProjectStore.getState().playBookmarks(['b1', 'missing', 'other', 'b2', 'b3'], 5);
  expect(useProjectStore.getState()).toMatchObject({
    previewMode: { kind: 'bookmarks', bookmarkIds: ['b1', 'b2', 'b3'], index: 0, sourceId: 's1', rewindSeconds: 5 },
    selectedClipId: null, sequenceEditContext: null, dirty: false,
  });
  expect(bookmarkRange(useProjectStore.getState().project, useProjectStore.getState().previewMode))
    .toEqual({ id: 'b1', start: 0, end: 14 });
  useProjectStore.getState().advanceBookmark('b1');
  expect(useProjectStore.getState().previewMode).toMatchObject({ index: 1 });
  expect(bookmarkRange(useProjectStore.getState().project, useProjectStore.getState().previewMode))
    .toEqual({ id: 'b2', start: 15, end: 30 });
  // Repeated end events from the old item must not skip the new item.
  useProjectStore.getState().advanceBookmark('b1');
  expect(useProjectStore.getState().previewMode).toMatchObject({ index: 1 });
  useProjectStore.getState().advanceBookmark('b2');
  expect(useProjectStore.getState().previewMode).toMatchObject({ index: 2 });
  useProjectStore.getState().advanceBookmark('b3');
  expect(useProjectStore.getState().previewMode).toEqual({ kind: 'source' });
});

test.each([
  ['zero', 0, 10],
  ['b1', 0, 14],
  ['b2', 15, 30],
  ['b3', 114, 120],
] as const)('bookmark %s plays 5 seconds before and 10 after, within video bounds', (id, start, end) => {
  useProjectStore.getState().playBookmarks([id]);
  const state = useProjectStore.getState();
  expect(bookmarkRange(state.project, state.previewMode)).toEqual({ id, start, end });
});

test('deleted upcoming bookmarks are skipped and deleting the current bookmark stops playback', () => {
  const st = useProjectStore.getState();
  st.playBookmarks(['b1', 'b2', 'b3'], 10);
  st.deleteBookmark('b2');
  st.advanceBookmark('b1');
  expect(useProjectStore.getState().previewMode).toMatchObject({ index: 2 });
  st.deleteBookmark('b3');
  expect(useProjectStore.getState().previewMode).toEqual({ kind: 'source' });
  expect(useProjectStore.getState().pauseRequest).not.toBeNull();
});

test.each(['seek', 'source', 'project', 'clip'] as const)('%s navigation cancels Play all', action => {
  const st = useProjectStore.getState();
  st.playBookmarks(['b1', 'b2'], 10);
  if (action === 'seek') st.requestSeek(30);
  if (action === 'source') st.setActiveSourceId('s2');
  if (action === 'project') st.setProject(st.project);
  if (action === 'clip') st.selectClip(null);
  expect(useProjectStore.getState().previewMode.kind).toBe('source');
});

test('empty lists and zero rewind do not start a playlist', () => {
  const st = useProjectStore.getState();
  st.playBookmarks([], 10);
  st.playBookmarks(['b1'], 0);
  expect(useProjectStore.getState().previewMode).toEqual({ kind: 'source' });
});

test('stopping and starting continues from the current bookmark instead of the first', () => {
  const st = useProjectStore.getState();
  st.playBookmarks(['b1', 'b2', 'b3']);
  st.advanceBookmark('b1');
  st.viewSource();
  st.requestPause();
  st.playBookmarks(['b1', 'b2', 'b3']);
  expect(useProjectStore.getState().previewMode).toMatchObject({ bookmarkIds: ['b2', 'b3'], index: 0 });
  expect(bookmarkRange(useProjectStore.getState().project, useProjectStore.getState().previewMode))
    .toEqual({ id: 'b2', start: 15, end: 30 });
});

test('selecting a bookmark sets the next Play all starting point', () => {
  const st = useProjectStore.getState();
  st.setBookmarkPlaybackStart('b3');
  st.requestSeek(114);
  st.playBookmarks(['b1', 'b2', 'b3']);
  expect(useProjectStore.getState().previewMode).toMatchObject({ bookmarkIds: ['b3'], index: 0 });
});

test('the highlighted bookmark can be the initial starting point, and a new project clears it', () => {
  const st = useProjectStore.getState();
  st.playBookmarks(['b1', 'b2', 'b3'], 5, 'b2');
  expect(useProjectStore.getState().previewMode).toMatchObject({ bookmarkIds: ['b2', 'b3'] });
  st.setProject(st.project);
  st.playBookmarks(['b1', 'b2', 'b3']);
  expect(useProjectStore.getState().previewMode).toMatchObject({ bookmarkIds: ['b1', 'b2', 'b3'] });
});
