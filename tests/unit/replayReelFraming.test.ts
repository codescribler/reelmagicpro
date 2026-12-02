import { makeSkillReplay } from '../../src/shared/skillReplay';
import { ReelFramingCapture } from '../../src/renderer/state/reelFramingCapture';
import { parseAndClampProject } from '../../src/main/project/schema';
import { serializeProject } from '../../src/main/project/io';
import { updateClipTiming } from '../../src/shared/clipTiming';
import type { Clip } from '../../src/shared/types';
import { useProjectStore } from '../../src/renderer/state/projectStore';

const source = { id: 's1', path: 'game.mp4', duration: 20, width: 1920, height: 1080, fps: 30 };
const clip: Clip = { id: 'c', name: 'Skill', in: 2, out: 10, speed: 1,
  zoom: { x: 0, y: 0, width: 1920, height: 1080 }, focusMarkers: [],
  skillMoment: { enabled: true, time: 6, cx: 1200, cy: 600 },
  reelFraming: { panPath: [{ t: 0, cx: 800 }, { t: 8, cx: 900 }],
    replayIn: 4.6, replayPanPath: [{ t: 0, cx: 600 }, { t: 2.6, cx: 1000 }] } };

test('the appended replay uses the framing recorded for its part of the clip', () => {
  const path = makeSkillReplay(clip, source)!.reelFraming!.panPath;
  expect(path).toHaveLength(2);
  expect(path[0]).toEqual({ t: 0, cx: 600 });
  expect(path[1]!.t).toBeCloseTo(2.6);
  expect(path[1]!.cx).toBe(1000);
  expect(clip.reelFraming!.panPath[0]!.cx).toBe(800);
});

test('framing capture keeps repeated source frames in the main play and replay separate', () => {
  const capture = new ReelFramingCapture();
  capture.append(false, clip, 2, 800);
  capture.append(false, clip, 6, 900);
  capture.append(false, clip, 10, 1000);
  const replay = makeSkillReplay(clip, source)!;
  capture.append(true, replay, replay.in, 600);
  capture.append(true, replay, 6, 700);
  capture.append(true, replay, replay.out, 1000);
  expect(capture.main).toEqual([{ t: 0, cx: 800 }, { t: 4, cx: 900 }, { t: 8, cx: 1000 }]);
  expect(capture.replay[0]).toEqual({ t: 0, cx: 600 });
  expect(capture.replay[1]!.t).toBeCloseTo(1.4);
  expect(capture.replay[2]!.t).toBeCloseTo(2.6);
});

test('replay framing survives trimming, disabling and re-enabling the skill replay', () => {
  const trimmed = updateClipTiming(clip, { in: 5 });
  const path = makeSkillReplay(trimmed, source)!.reelFraming!.panPath;
  expect(path[0]!.t).toBe(0);
  expect(path[0]!.cx).toBeCloseTo(600 + 400 * 0.4 / 2.6);
  const off = updateClipTiming(trimmed, { skillMoment: { ...clip.skillMoment!, enabled: false } });
  expect(makeSkillReplay(off, source)).toBeNull();
  const on = updateClipTiming(off, { skillMoment: clip.skillMoment });
  expect(makeSkillReplay(on, source)!.reelFraming).toEqual(makeSkillReplay(trimmed, source)!.reelFraming);
});

test.each([false, true])('both framing paths survive project save/load, multiple sources: %s', multi => {
  const project = parseAndClampProject({ version: multi ? 2 : 1, sourceVideo: source,
    ...(multi ? { sources: [source, { ...source, id: 's2' }] } : {}),
    clips: [clip], sequence: [], bookmarks: [],
  }).project;
  const reopened = parseAndClampProject(JSON.parse(JSON.stringify(serializeProject(project)))).project;
  expect(reopened.clips[0]!.reelFraming).toEqual(clip.reelFraming);
});

test('reframing a trimmed clip becomes the basis for subsequent trims', () => {
  const st = useProjectStore.getState();
  st.setProject(parseAndClampProject({ version: 1, sourceVideo: source,
    clips: [updateClipTiming(clip, { in: 3 })], sequence: [], bookmarks: [] }).project);
  st.setReelFraming('c', { ...clip.reelFraming!, panPath: [{ t: 0, cx: 1200 }, { t: 7, cx: 1200 }] });
  st.updateClip('c', { in: 4 });
  expect(useProjectStore.getState().project!.clips[0]!.reelFraming!.panPath[0]!.cx).toBe(1200);
});

test('a sequence framing pass saves both sections on its editable occurrence', () => {
  const st = useProjectStore.getState();
  st.setProject(parseAndClampProject({ version: 1, sourceVideo: source,
    clips: [clip], sequence: [{ clipId: 'c' }], bookmarks: [] }).project);
  st.setPreviewMode({ kind: 'sequence', index: 0 });
  st.setPreviewMode({ kind: 'frame-reel', clipId: 'c' });
  const framing = { ...clip.reelFraming!, replayPanPath: [{ t: 0, cx: 1400 }, { t: 2.6, cx: 1400 }] };
  st.setReelFraming('c', framing);
  const project = useProjectStore.getState().project!;
  expect(project.clips.find(c => c.id === 'c')!.reelFraming).toEqual(clip.reelFraming);
  expect(project.clips.find(c => c.id === project.sequence[0]!.clipId)!.reelFraming).toEqual(framing);
});

test('marking a different skill releases the old replay framing for the new camera move', () => {
  const st = useProjectStore.getState();
  st.setProject(parseAndClampProject({ version: 1, sourceVideo: source,
    clips: [clip], sequence: [], bookmarks: [] }).project);
  st.markSkillMoment('c', 7, 1400, 600);
  const marked = useProjectStore.getState().project!.clips[0]!;
  expect(marked.reelFraming!.panPath).toEqual(clip.reelFraming!.panPath);
  expect(marked.reelFraming!.replayPanPath).toBeUndefined();
});
