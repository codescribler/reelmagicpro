import { makeSkillReplay, presentationElapsed, presentationSourceAt, presentationDuration } from '../../src/shared/skillReplay';
import { clipPlaybackDuration, clipPlaybackRate } from '../../src/shared/playbackTiming';
import { clipCropAt } from '../../src/shared/dynamicZoom';
import { useProjectStore } from '../../src/renderer/state/projectStore';
import { SkillReplaySession } from '../../src/renderer/state/skillReplaySession';
import type { Clip, Project } from '../../src/shared/types';

const source = { id: 's1', path: 'game.mp4', width: 1920, height: 1080, duration: 20, fps: 30 };
const clip: Clip = { id: 'c1', name: 'Skill', in: 2, out: 10, speed: 1,
  zoom: { x: 0, y: 0, width: 1920, height: 1080 }, focusMarkers: [],
  skillMoment: { enabled: true, time: 6, cx: 1200, cy: 600 } };

test('the replay eases from normal speed into slow motion and uses no artificial circle', () => {
  const replay = makeSkillReplay(clip, source)!;
  expect(replay.focusMarkers).toEqual([]);
  expect(clipPlaybackRate(replay, 0)).toBeGreaterThan(0.95);
  expect(clipPlaybackRate(replay, 0.4)).toBeLessThan(0.95);
  expect(clipPlaybackRate(replay, 0.4)).toBeGreaterThan(0.5);
  expect(clipPlaybackRate(replay, 1.2)).toBeCloseTo(0.5);
  const start = clipCropAt(replay, source, 0);
  const midway = clipCropAt(replay, source, 0.4);
  const action = clipCropAt(replay, source, 1.4);
  const end = clipCropAt(replay, source, replay.out - replay.in);
  expect(start.width).toBeCloseTo(1920);
  expect(midway.width).toBeLessThan(start.width);
  expect(midway.width).toBeGreaterThan(action.width);
  expect(end.width).toBeCloseTo(action.width);
});

test('music and duration mapping use the eased replay clock in both directions', () => {
  const replay = makeSkillReplay(clip, source)!;
  expect(presentationDuration(clip)).toBeCloseTo(8 + clipPlaybackDuration(replay));
  expect(presentationDuration(clip)).toBeLessThan(13.2);
  const elapsed = presentationElapsed(clip, 6, true);
  expect(elapsed).toBeGreaterThan(9.4);
  expect(elapsed).toBeLessThan(10.8);
  expect(presentationSourceAt(clip, elapsed)).toEqual({ time: 6, replay: true });
});

test('an already slow clip does not get an unnecessary speed-up', () => {
  const replay = makeSkillReplay({ ...clip, speed: 0.25 }, source)!;
  expect(clipPlaybackRate(replay, 0)).toBeCloseTo(0.25);
  expect(clipPlaybackRate(replay, 1.4)).toBeCloseTo(0.25);
});

test('main Play restarts the full clip even after watching or pausing its replay', () => {
  const project: Project = { version: 1, sources: [source], sourceVideo: source, clips: [clip], sequence: [], bookmarks: [] };
  const st = useProjectStore.getState();
  st.setProject(project);
  st.watchSkillReplay('c1');
  const before = useProjectStore.getState();
  const session = new SkillReplaySession();
  const key = (token: number) => `clip:c1:${token}`;
  session.start(key(before.replayToken));
  st.playFullClip('c1');
  const after = useProjectStore.getState();
  expect(after.previewMode).toEqual({ kind: 'clip', clipId: 'c1' });
  expect(after.replayToken).toBe(before.replayToken + 1);
  expect(after.skillMarkingClipId).toBeNull();
  expect(session.enter(key(after.replayToken))).toBe(false);
  expect(after.project!.clips[0]).toBe(clip);
  expect(after.dirty).toBe(false);
});
