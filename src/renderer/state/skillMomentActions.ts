import type { State } from './projectStore';
import { resolveSourceForClip } from '../../shared/resolveSource';

export interface SkillMomentActions {
  skillMarkingClipId: string | null;
  skillReplayRequest: { clipId: string; token: number } | null;
  armSkillMoment: (clipId: string | null) => void;
  watchSkillReplay: (clipId: string) => void;
  playFullClip: (clipId: string) => void;
  markSkillMoment: (clipId: string, time: number, cx: number, cy: number) => void;
}

export function skillMomentActions(set: (patch: Partial<State>) => void, get: () => State): SkillMomentActions {
  return {
    skillMarkingClipId: null,
    skillReplayRequest: null,
    playFullClip: clipId => {
      if (!get().project?.clips.some(c => c.id === clipId)) return;
      get().setPreviewMode({ kind: 'clip', clipId });
      set({ skillMarkingClipId: null, skillReplayRequest: null });
      get().replayClip();
    },
    watchSkillReplay: clipId => {
      get().setPreviewMode({ kind: 'clip', clipId });
      set({ skillMarkingClipId: null,
        skillReplayRequest: { clipId, token: (get().skillReplayRequest?.token ?? 0) + 1 } });
    },
    armSkillMoment: clipId => {
      if (!clipId) { set({ skillMarkingClipId: null }); return; }
      if (!get().project?.clips.some(c => c.id === clipId)) return;
      get().setPreviewMode({ kind: 'clip', clipId });
      set({ skillMarkingClipId: clipId });
      get().replayClip();
    },
    markSkillMoment: (clipId, time, cx, cy) => {
      const state = get();
      const clip = state.project?.clips.find(c => c.id === clipId);
      const source = clip && state.project && resolveSourceForClip(state.project, clip);
      if (!clip || !source || ![time, cx, cy].every(Number.isFinite)) return;
      const t = Math.max(clip.in, Math.min(clip.out, Math.round(time * source.fps) / source.fps));
      const moment = { enabled: true, time: t,
        cx: Math.max(0, Math.min(source.width, cx)), cy: Math.max(0, Math.min(source.height, cy)) };
      const moved = moment.time !== clip.skillMoment?.time || moment.cx !== clip.skillMoment?.cx || moment.cy !== clip.skillMoment?.cy;
      // A new camera move needs a new framing pass; toggling the saved replay
      // off/on still preserves its custom framing through updateClip.
      const framing = moved && clip.reelFraming ? { panPath: clip.reelFraming.panPath } : undefined;
      state.updateClip(clipId, { skillMoment: moment, ...(framing ? { reelFraming: framing } : {}) });
      set({ skillMarkingClipId: null });
      state.requestPause();
    },
  };
}
