import type { Clip, SourceMeta } from './types';
import { cameraCrop, clipCropAt, normalizeZoomPath } from './dynamicZoom';
import { clipOutputTime, clipSourceTime, clipPlaybackDuration, rampedTimeMap } from './playbackTiming';
import { replayReelPath } from './reelFramingTiming';

export const SKILL_REPLAY_SPEED = 0.5;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (v: number) => { const x = clamp(v, 0, 1); return x * x * (3 - 2 * x); };

export function skillReplayRange(clip: Clip) {
  const moment = clip.skillMoment;
  if (!moment?.enabled || ![moment.time, moment.cx, moment.cy].every(Number.isFinite)
    || moment.time < clip.in || moment.time > clip.out) return null;
  const start = Math.max(clip.in, moment.time - 1.4);
  const end = Math.min(clip.out, moment.time + 1.2);
  return end > start ? { start, end } : null;
}

export function presentationDuration(clip: Clip): number {
  const range = skillReplayRange(clip);
  return clipPlaybackDuration(clip) + (range ? clipOutputTime(replayClock(clip, range), range.end - range.start) : 0);
}

export function presentationElapsed(clip: Clip, sourceTime: number, replay = false): number {
  const range = replay && skillReplayRange(clip);
  return range ? clipPlaybackDuration(clip) + clipOutputTime(replayClock(clip, range), sourceTime - range.start)
    : clipOutputTime(clip, sourceTime - clip.in);
}

export function presentationSourceAt(clip: Clip, elapsed: number) {
  const main = clipPlaybackDuration(clip);
  const range = skillReplayRange(clip);
  return range && elapsed >= main
    ? { time: range.start + clipSourceTime(replayClock(clip, range), elapsed - main), replay: true }
    : { time: clip.in + clipSourceTime(clip, elapsed), replay: false };
}

function replayClock(clip: Clip, range: { start: number; end: number }) {
  const duration = range.end - range.start;
  const settle = Math.min(0.9, Math.max(0, clip.skillMoment!.time - range.start - 0.2), duration * 0.45);
  const speed = Math.min(SKILL_REPLAY_SPEED, clip.speed);
  return { speed, settle, timeMap: rampedTimeMap(duration, clip.speed, speed, settle) };
}

export function skillPointFromPreview(clip: Clip, source: SourceMeta, time: number, x: number, y: number) {
  const crop = clipCropAt(clip, source, time - clip.in);
  return { cx: crop.x + clamp(x, 0, 1) * crop.width, cy: crop.y + clamp(y, 0, 1) * crop.height };
}

/** Derived for playback/export only; the library retains the original clip. */
export function makeSkillReplay(clip: Clip, source: SourceMeta): Clip | null {
  const range = skillReplayRange(clip);
  if (!range) return null;
  const moment = clip.skillMoment!;
  const duration = range.end - range.start;
  const clock = replayClock(clip, range);
  const crop = clipCropAt(clip, source, range.start - clip.in);
  const initial = { cx: crop.x + crop.width / 2, cy: crop.y + crop.height / 2, zoom: source.width / crop.width };
  const zoom = Math.min(6, Math.max(2.2, initial.zoom));
  const settle = clock.settle;
  const path = Array.from({ length: 33 }, (_, i) => {
    const t = duration * i / 32;
    const f = settle > 0 ? smooth(t / settle) : 1;
    return { t, cx: initial.cx + (moment.cx - initial.cx) * f,
      cy: initial.cy + (moment.cy - initial.cy) * f,
      zoom: initial.zoom + (zoom - initial.zoom) * f };
  });
  const zoomPath = normalizeZoomPath(path, source, duration);
  return {
    ...clip, id: `${clip.id}__skill-replay`, name: `${clip.name} — Skill replay`,
    in: range.start, out: range.end, speed: clock.speed, timeMap: clock.timeMap,
    skillMoment: undefined, timingSource: undefined, backingTrack: undefined,
    zoomPath,
    // Reel panning happens after the zoom, so follow the point in that space.
    reelFraming: { panPath: replayReelPath(clip.reelFraming, range.start, duration) ?? zoomPath.map(point => {
      const crop = cameraCrop(point, source);
      return { t: point.t, cx: (moment.cx - crop.x) * source.width / crop.width };
    }) },
    focusMarkers: [],
  };
}
