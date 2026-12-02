import { makeSkillReplay, presentationDuration, presentationElapsed, presentationSourceAt, skillReplayRange, skillPointFromPreview } from '../../src/shared/skillReplay';
import { clipCropAt } from '../../src/shared/dynamicZoom';
import { useProjectStore } from '../../src/renderer/state/projectStore';
import { parseAndClampProject } from '../../src/main/project/schema';
import { serializeProject } from '../../src/main/project/io';
import type { Clip } from '../../src/shared/types';
import { updateClipTiming } from '../../src/shared/clipTiming';

const source = { id: 's1', path: 'game.mp4', duration: 20, width: 1920, height: 1080, fps: 30 };
const clip: Clip = { id: 'c1', name: 'Skill', in: 2, out: 10, speed: 1,
  zoom: { x: 0, y: 0, width: 1920, height: 1080 }, focusMarkers: [],
  skillMoment: { enabled: true, time: 6, cx: 1200, cy: 600 } };

test('skill replay appends a short half-speed window without changing the original', () => {
  const replay = makeSkillReplay(clip, source)!;
  expect(replay).toMatchObject({ in: 4.6, out: 7.2, speed: 0.5 });
  expect(replay.skillMoment).toBeUndefined();
  expect(presentationDuration(clip)).toBeCloseTo(12.67);
  expect(clip.in).toBe(2);
  expect(clip.zoomPath).toBeUndefined();
  const crop = clipCropAt(replay, source, 6 - replay.in);
  expect(crop.width).toBeCloseTo(1920 / 2.2);
  expect(crop.x + crop.width / 2).toBeCloseTo(1200);
  expect(crop.y + crop.height / 2).toBeCloseTo(600);
  const pan = replay.reelFraming!.panPath;
  expect(pan[Math.floor(pan.length / 2)]!.cx).toBeCloseTo(960);
  expect(replay.focusMarkers).toEqual([]);
});

test('click mapping accounts for the displayed crop and scale', () => {
  const cropped = { ...clip, zoom: { x: 500, y: 200, width: 800, height: 450 } };
  expect(skillPointFromPreview(cropped, source, 6, 0.25, 0.75)).toEqual({ cx: 700, cy: 537.5 });
});

test('disabled and trimmed-out moments preserve their mark without adding a replay', () => {
  const off = { ...clip, skillMoment: { ...clip.skillMoment!, enabled: false } };
  expect(makeSkillReplay(off, source)).toBeNull();
  expect(presentationDuration(off)).toBe(8);
  expect(skillReplayRange({ ...clip, in: 7 })).toBeNull();
  expect(makeSkillReplay({ ...clip, in: 6 }, source)!.in).toBe(6);
  expect(makeSkillReplay({ ...clip, out: 6 }, source)!.out).toBe(6);
});

test('the zoom stays in the image at the edge and keeps the marked point visible', () => {
  const replay = makeSkillReplay({ ...clip, skillMoment: { ...clip.skillMoment!, cx: 10, cy: 20 } }, source)!;
  for (const point of replay.zoomPath!) {
    const crop = clipCropAt(replay, source, point.t);
    expect(crop.x).toBeGreaterThanOrEqual(0);
    expect(crop.y).toBeGreaterThanOrEqual(0);
    expect(crop.x + crop.width).toBeLessThanOrEqual(1920.00001);
    expect(crop.y + crop.height).toBeLessThanOrEqual(1080.00001);
  }
});

test('marking captures source time and coordinates and persists the enabled toggle', () => {
  const st = useProjectStore.getState();
  st.setProject(parseAndClampProject({ version: 1, sourceVideo: source, clips: [{ ...clip, skillMoment: undefined }], sequence: [], bookmarks: [] }).project);
  st.armSkillMoment('c1');
  st.markSkillMoment('c1', 6.01, 1200, 600);
  expect(useProjectStore.getState().skillMarkingClipId).toBeNull();
  const marked = useProjectStore.getState().project!.clips[0]!;
  expect(marked.skillMoment).toMatchObject({ enabled: true, cx: 1200, cy: 600 });
  expect(marked.skillMoment!.time).toBeCloseTo(6);
  st.updateClip('c1', { skillMoment: { ...marked.skillMoment!, enabled: false } });
  const loaded = parseAndClampProject(JSON.parse(JSON.stringify(serializeProject(useProjectStore.getState().project!)))).project;
  expect(loaded.clips[0]!.skillMoment).toEqual({ enabled: false, time: 6, cx: 1200, cy: 600 });
});

test('arming skill marking restarts playback without changing the saved clip speed', () => {
  const st = useProjectStore.getState();
  st.setProject(parseAndClampProject({ version: 1, sourceVideo: source,
    clips: [clip], sequence: [], bookmarks: [] }).project);
  const token = useProjectStore.getState().replayToken;
  st.armSkillMoment('c1');
  expect(useProjectStore.getState().replayToken).toBe(token + 1);
  expect(useProjectStore.getState().skillMarkingClipId).toBe('c1');
  expect(useProjectStore.getState().project!.clips[0]!.speed).toBe(1);
  st.armSkillMoment(null);
  expect(useProjectStore.getState().skillMarkingClipId).toBeNull();
  expect(useProjectStore.getState().replayToken).toBe(token + 1);
  expect(useProjectStore.getState().dirty).toBe(false);
});

test('adding and disabling the replay retimes music anchored in a following clip', () => {
  const st = useProjectStore.getState();
  const main = { ...clip, skillMoment: undefined };
  st.setProject(parseAndClampProject({ version: 1, sourceVideo: source,
    clips: [main, { ...main, id: 'c2', in: 0, out: 4 }], sequence: [], bookmarks: [] }).project);
  st.appendToSequence('c1');
  st.appendToSequence('c2');
  st.setSequenceBackingTrack({ path: 'music.mp3', volume: 1, muteSource: true, videoMomentSec: 9, offsetSec: 0 });
  st.updateClip('c1', { skillMoment: clip.skillMoment });
  expect(useProjectStore.getState().project!.sequenceBackingTrack!.videoMomentSec).toBeCloseTo(13.67);
  expect(useProjectStore.getState().project!.sequenceBackingTrack!.offsetSec).toBeCloseTo(4.67);
  st.updateClip('c1', { skillMoment: { ...clip.skillMoment!, enabled: false } });
  expect(useProjectStore.getState().project!.sequenceBackingTrack!.videoMomentSec).toBeCloseTo(9);
  expect(useProjectStore.getState().project!.sequenceBackingTrack!.offsetSec).toBeCloseTo(0);
});

test('marking a sequence occurrence creates its editable version and preserves the library clip', () => {
  const st = useProjectStore.getState();
  st.setProject(parseAndClampProject({ version: 1, sourceVideo: source,
    clips: [{ ...clip, skillMoment: undefined }], sequence: [{ clipId: 'c1' }], bookmarks: [] }).project);
  st.setPreviewMode({ kind: 'sequence', index: 0 });
  st.armSkillMoment('c1');
  st.markSkillMoment('c1', 6, 1200, 600);
  const project = useProjectStore.getState().project!;
  expect(project.clips.find(c => c.id === 'c1')!.skillMoment).toBeUndefined();
  const version = project.clips.find(c => c.id === project.sequence[0]!.clipId)!;
  expect(version.id).not.toBe('c1');
  expect(version.skillMoment).toMatchObject({ enabled: true, time: 6, cx: 1200, cy: 600 });
});

test('a music marker in the replay follows its source frame through trims and re-marking', () => {
  const marker = presentationElapsed(clip, 6, true);
  const musical: Clip = { ...clip, backingTrack: { path: 'song.mp3', volume: 0.5, muteSource: true,
    videoMomentSec: marker, musicMomentSec: 8, offsetSec: marker - 8 } };
  const trimmed = updateClipTiming(musical, { in: 3 });
  expect(trimmed.backingTrack!.videoMomentSec).toBeCloseTo(marker - 1);
  expect(trimmed.backingTrack!.offsetSec).toBeCloseTo(marker - 9);
  const moved = updateClipTiming(musical, { skillMoment: { ...clip.skillMoment!, time: 7 } });
  expect(presentationSourceAt(moved, moved.backingTrack!.videoMomentSec!).time).toBeCloseTo(6);
  expect(moved.backingTrack!.offsetSec).toBeCloseTo(moved.backingTrack!.videoMomentSec! - 8);
  const off = updateClipTiming(musical, { skillMoment: { ...clip.skillMoment!, enabled: false } });
  expect(off.backingTrack!.videoMomentSec).toBeUndefined();
  const on = updateClipTiming(off, { skillMoment: clip.skillMoment });
  expect(on.backingTrack!.videoMomentSec).toBeCloseTo(marker);
  expect(on.backingTrack!.offsetSec).toBeCloseTo(marker - 8);
});

test('sequence replay music follows a re-marked window of equal duration and survives Off/On', () => {
  const st = useProjectStore.getState();
  const marker = presentationElapsed(clip, 6, true);
  st.setProject(parseAndClampProject({ version: 1, sourceVideo: source,
    clips: [clip], sequence: [{ clipId: 'c1' }], bookmarks: [],
    sequenceBackingTrack: { path: 'music.mp3', volume: 1, muteSource: true, videoMomentSec: marker, offsetSec: marker - 8 },
  }).project);
  st.updateClip('c1', { skillMoment: { ...clip.skillMoment!, time: 7 } });
  const moved = useProjectStore.getState().project!;
  const expectedMarker = moved.sequenceBackingTrack!.videoMomentSec!;
  expect(presentationSourceAt(moved.clips[0]!, expectedMarker).time).toBeCloseTo(6);
  expect(moved.sequenceBackingTrack!.offsetSec).toBeCloseTo(expectedMarker - 8);
  st.updateClip('c1', { skillMoment: { ...clip.skillMoment!, time: 7, enabled: false } });
  expect(useProjectStore.getState().project!.sequenceBackingTrack!.videoMomentSec).toBeUndefined();
  const saved = parseAndClampProject(JSON.parse(JSON.stringify(serializeProject(useProjectStore.getState().project!)))).project;
  st.setProject(saved);
  st.updateClip('c1', { skillMoment: { ...clip.skillMoment!, time: 7 } });
  expect(useProjectStore.getState().project!.sequenceBackingTrack!.videoMomentSec).toBeCloseTo(expectedMarker);
  expect(useProjectStore.getState().project!.sequenceBackingTrack!.offsetSec).toBeCloseTo(expectedMarker - 8);
});
