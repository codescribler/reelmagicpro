import { create } from 'zustand';
import type { Project, Clip, SourceMeta, SourceVideo, SequenceEntry, ZoomRect, FocusMarker, Bookmark, ExportProgress, BackingTrack, ReelFraming, PlayerProfile } from '../../shared/types';
import { newSourceId, resolveSource } from '../../shared/resolveSource';
import { updateClipTiming, updateMarkerTiming } from '../../shared/clipTiming';
import { pruneSequenceClips, restoreActiveSequence, syncActiveSequence } from '../../shared/namedSequences';
import { namedSequenceActions } from './namedSequenceActions';
import type { NamedSequenceActions } from './namedSequenceActions';
import { editSequenceClip, previewModeState, sequenceEntriesState } from './sequenceClipEditing';
import type { SequenceEditContext } from './sequenceClipEditing';
import { bookmarkPlaybackActions } from './bookmarkPlayback';
import type { BookmarkPlaybackActions, BookmarkPreviewMode } from './bookmarkPlayback';
import { bookmarkPromotionActions } from './bookmarkPromotion';
import type { BookmarkPromotionActions } from './bookmarkPromotion';
import { skillMomentActions } from './skillMomentActions';
import type { SkillMomentActions } from './skillMomentActions';

// Strip a SourceVideo down to the plain SourceMeta fields used by the
// in-memory `project.sourceVideo` mirror. Matches parseAndClampProject's
// behaviour so the in-memory shape is consistent regardless of whether the
// project was loaded from disk or built up by the store actions below.
function toSourceMeta(sv: { path: string; duration: number; width: number; height: number; fps: number }): SourceMeta {
  return {
    path: sv.path, duration: sv.duration,
    width: sv.width, height: sv.height, fps: sv.fps,
  };
}

export type PreviewMode =
  | { kind: 'idle' }
  | { kind: 'source' }
  | BookmarkPreviewMode
  | { kind: 'clip'; clipId: string }
  | { kind: 'sequence'; index: number }
  | { kind: 'set-zoom'; clipId: string }
  | { kind: 'record-zoom'; clipId: string }
  | { kind: 'track-marker'; clipId: string; markerId: string }
  | { kind: 'frame-reel'; clipId: string };

export interface State extends NamedSequenceActions, BookmarkPlaybackActions, BookmarkPromotionActions, SkillMomentActions {
  project: Project | null;
  projectPath: string | null;
  dirty: boolean;
  selectedClipId: string | null;
  sequenceEditContext: SequenceEditContext | null;
  previewMode: PreviewMode;
  invalidClipIds: Set<string>;

  // Bumped each time a clip is added. Subscribed to by App / ClipDetail to
  // play a brief "look here" animation on the right panel and the export
  // button so the just-created clip doesn't land silently in the corner.
  clipCreatedToken: number;
  // Bumped each time a clip is appended to the sequence. Drives a flash on
  // the sequence bar so the user sees their clip land there — important
  // because the bar lives at the bottom of the screen, far from where they
  // clicked the button on the right panel.
  sequenceAppendToken: number;

  // Which source is currently loaded into the preview / timeline. Always
  // points to a source in the project's sources array (or null when no
  // project is open). Used by Phase-2 UI to pick which video the <video>
  // element should load and which source's clips / bookmarks belong to the
  // timeline at any moment.
  activeSourceId: string | null;

  setProject: (p: Project | null, path?: string | null) => void;
  setProjectPath: (path: string | null) => void;
  markClean: () => void;
  setSource: (s: SourceMeta) => void;
  addSource: (s: SourceMeta, opts?: { name?: string }) => string;
  removeSource: (sourceId: string, opts?: { cascade?: boolean }) => { ok: boolean; reason?: string };
  renameSource: (sourceId: string, name: string) => void;
  reorderSources: (from: number, to: number) => void;
  setActiveSourceId: (sourceId: string, opts?: { preservePreview?: boolean }) => void;
  addClip: (clip: Clip) => void;
  updateClip: (id: string, patch: Partial<Clip>) => void;
  deleteClip: (id: string) => void;
  duplicateClip: (id: string) => string | null;
  selectClip: (id: string | null) => void;
  viewSource: () => void;
  setPreviewMode: (m: PreviewMode) => void;
  replayToken: number;
  replayClip: () => void;
  appendToSequence: (clipId: string) => void;
  reorderSequence: (from: number, to: number) => void;
  removeFromSequence: (index: number) => void;
  clearSequence: () => void;
  setSequenceBackingTrack: (track: BackingTrack | undefined) => void;
  setSequenceBrightness: (value: number | undefined) => void;

  // Fine-grained adjustment of a clip's in or out point. Deltas come in as
  // seconds; the action clamps against source bounds, the opposite endpoint
  // (with a minimum clip length so the clip can't collapse), and pulls any
  // focus markers inward so they stay within the new clip range. After
  // moving the boundary the preview seeks to it and pauses, so the user
  // sees the exact frame they just landed on.
  nudgeClipBoundary: (clipId: string, which: 'in' | 'out', deltaSec: number) => void;

  addFocusMarker: (clipId: string, marker: FocusMarker) => void;
  updateFocusMarker: (clipId: string, markerId: string, patch: Partial<FocusMarker>) => void;
  deleteFocusMarker: (clipId: string, markerId: string) => void;
  togglePrimaryMarker: (clipId: string, markerId: string) => void;
  // Set or clear a clip's reel-framing pan path. Pass undefined to clear (the
  // field is deleted so saved projects stay minimal).
  setReelFraming: (clipId: string, framing: ReelFraming | undefined) => void;

  addBookmark: (time: number, player?: Pick<PlayerProfile, 'id' | 'name'>) => void;
  updateBookmark: (id: string, patch: Partial<Bookmark>) => void;
  deleteBookmark: (id: string) => void;

  // Token-based seek request: incrementing the token tells Preview to jump
  // the video element to `time`. Bookmark click and skip-to-bookmark go
  // through here so we can also force the preview into source mode.
  seekRequest: { time: number; token: number } | null;
  requestSeek: (time: number) => void;

  // Token-based relative skip. Lets the clip editor and the preview overlay
  // share one mechanism for ±5s nudges without each owning its own video ref.
  skipRequest: { delta: number; token: number } | null;
  requestSkip: (delta: number) => void;

  // Token-based pause. Used by the timeline's "Set out (from preview)" button
  // so the user doesn't blow past the moment they just marked.
  pauseRequest: { token: number } | null;
  requestPause: () => void;

  // In-progress clip mark. `out: null` while between Start and End presses;
  // never lives as `out: number` (End commits and immediately clears). Lifted
  // out of the old Timeline component so the TransportBar's Start/End buttons
  // and the [ / ] / Esc keyboard handlers can share a single source of truth.
  marking: { in: number; out: null } | null;
  startMarking: (time: number) => void;
  endMarking: (time: number) => void;
  cancelMarking: () => void;

  activeRun: ExportProgress | null;
  exportLabel: string | null;
  exportResult: { ok: boolean; outputPath?: string; outputPaths?: string[]; outputDirectory?: string; error?: string } | null;
  startRun: (runId: string) => void;
  setProgress: (p: ExportProgress) => void;
  setExportResult: (r: { ok: boolean; outputPath?: string; outputPaths?: string[]; outputDirectory?: string; error?: string } | null) => void;
  clearRun: () => void;
}

function newId(): string {
  return 'clip_' + Math.random().toString(36).slice(2, 10);
}

function newMarkerId(): string {
  return 'fm_' + Math.random().toString(36).slice(2, 10);
}

function newBookmarkId(): string {
  return 'bm_' + Math.random().toString(36).slice(2, 10);
}

export const useProjectStore = create<State>((set, get) => ({
  ...namedSequenceActions(set, get),
  ...bookmarkPlaybackActions(set, get),
  ...bookmarkPromotionActions(set, get),
  ...skillMomentActions(set, get),
  project: null,
  projectPath: null,
  dirty: false,
  selectedClipId: null,
  sequenceEditContext: null,
  previewMode: { kind: 'idle' },
  invalidClipIds: new Set(),
  clipCreatedToken: 0,
  sequenceAppendToken: 0,
  activeSourceId: null,

  setProject: (p, path) => set(state => ({
    bookmarkPlaybackStartId: null,
    highlightedBookmarkId: null,
    skillMarkingClipId: null,
    skillReplayRequest: null,
    // Normalize on entry so older project files (or a stale main bundle
    // that hasn't picked up the bookmarks schema default yet) can't crash
    // the renderer with `project.bookmarks` being undefined.
    project: p ? restoreActiveSequence({ ...p, bookmarks: p.bookmarks ?? [] }) : null,
    projectPath: path ?? null, dirty: false,
    selectedClipId: null, previewMode: p ? { kind: 'source' } : { kind: 'idle' },
    sequenceEditContext: null,
    activeSourceId: p?.sources.find(s => s.id === p.playbackPosition?.sourceId)?.id ?? p?.sources[0]?.id ?? null,
    seekRequest: p ? { time: p.playbackPosition?.time ?? 0, token: (state.seekRequest?.token ?? 0) + 1 } : null,
  })),
  setProjectPath: (path) => set({ projectPath: path }),
  markClean: () => set({ dirty: false }),
  // First-source / replace-source entry point used by the empty-state CTA
  // and the Open-video menu item. Creates a fresh project when none exists,
  // or replaces the sole source when one does. To ADD a second source to an
  // existing project, callers should use addSource() instead — set up in
  // Phase 2's UI.
  setSource: (s) => set(state => {
    const id = newSourceId();
    const newSource: SourceVideo = { id, ...s };
    if (!state.project) {
      return {
        project: {
          version: 1,
          sourceVideo: s,
          sources: [newSource],
          clips: [], sequence: [], bookmarks: [],
        },
        dirty: true,
        previewMode: { kind: 'source' },
        activeSourceId: id, sequenceEditContext: null, selectedClipId: null,
      };
    }
    // Existing project: replace the primary source (and its sources[0]) but
    // keep clips / bookmarks / sequence intact. This matches pre-Phase-1
    // behaviour where "open a video" with a project already in place
    // swapped the underlying file. Phase 2's UI will route any "add another
    // video" affordance through addSource() instead so this code path
    // really does mean "replace."
    return {
      project: {
        ...state.project,
        sourceVideo: s,
        sources: [newSource, ...state.project.sources.slice(1)],
      },
      dirty: true,
      previewMode: { kind: 'source' },
      activeSourceId: id, sequenceEditContext: null, selectedClipId: null,
    };
  }),

  addSource: (s, opts) => {
    const id = newSourceId();
    const sv: SourceVideo = { id, ...s, ...(opts?.name ? { name: opts.name } : {}) };
    set(state => {
      if (!state.project) {
        return {
          project: {
            version: 1,
            sourceVideo: s,
            sources: [sv],
            clips: [], sequence: [], bookmarks: [],
          },
          dirty: true,
          previewMode: { kind: 'source' },
          activeSourceId: id, sequenceEditContext: null, selectedClipId: null,
        };
      }
      const sources = [...state.project.sources, sv];
      return {
        project: { ...state.project, sources },
        dirty: true,
        // Switch the preview to the freshly-added source — matches the user
        // expectation that "I just imported this video, I want to see it."
        previewMode: { kind: 'source' },
        activeSourceId: id,
        selectedClipId: null,
        sequenceEditContext: null,
      };
    });
    return id;
  },

  removeSource: (sourceId, opts) => {
    const state = get();
    if (!state.project) return { ok: false, reason: 'no_project' };
    const sources = state.project.sources;
    if (sources.length <= 1) return { ok: false, reason: 'last_source' };
    const idx = sources.findIndex(s => s.id === sourceId);
    if (idx < 0) return { ok: false, reason: 'unknown' };
    const usedByClips = state.project.clips.some(c =>
      (c.sourceId ?? sources[0]!.id) === sourceId
    );
    const usedByBookmarks = state.project.bookmarks.some(b =>
      (b.sourceId ?? sources[0]!.id) === sourceId
    );
    if ((usedByClips || usedByBookmarks) && !opts?.cascade) {
      return { ok: false, reason: 'in_use' };
    }
    set(s => {
      if (!s.project) return s;
      const nextSources = s.project.sources.filter(src => src.id !== sourceId);
      const removedClipIds = new Set(
        s.project.clips
          .filter(c => (c.sourceId ?? s.project!.sources[0]!.id) === sourceId)
          .map(c => c.id),
      );
      const clips = s.project.clips.filter(c => !removedClipIds.has(c.id));
      const bookmarks = s.project.bookmarks.filter(b =>
        (b.sourceId ?? s.project!.sources[0]!.id) !== sourceId
      );
      const sequence = s.project.sequence.filter(e => !removedClipIds.has(e.clipId));
      const sequenceState = sequenceEntriesState(s, sequence);
      const newPrimary = nextSources[0]!;
      const nextActive = s.activeSourceId === sourceId ? newPrimary.id : s.activeSourceId;
      return {
        ...sequenceState,
        project: pruneSequenceClips({
          ...s.project,
          sourceVideo: toSourceMeta(newPrimary),
          sources: nextSources,
          clips, bookmarks, sequence,
        }),
        activeSourceId: nextActive,
        selectedClipId: s.selectedClipId && removedClipIds.has(s.selectedClipId)
          ? null : sequenceState.selectedClipId,
        dirty: true,
      };
    });
    return { ok: true };
  },

  renameSource: (sourceId, name) => set(state => {
    if (!state.project) return state;
    const trimmed = name.trim();
    return {
      project: {
        ...state.project,
        sources: state.project.sources.map(src =>
          src.id === sourceId
            ? (trimmed ? { ...src, name: trimmed } : (() => {
                const { name: _drop, ...rest } = src; return rest;
              })())
            : src
        ),
      },
      dirty: true,
    };
  }),

  reorderSources: (from, to) => set(state => {
    if (!state.project) return state;
    const sources = [...state.project.sources];
    if (from < 0 || from >= sources.length || to < 0 || to >= sources.length) return state;
    const [moved] = sources.splice(from, 1);
    if (moved) sources.splice(to, 0, moved);
    // Reordering can change which source is sources[0], the implicit
    // default. Update sourceVideo to match so renderer reads stay
    // consistent.
    return {
      project: { ...state.project, sources, sourceVideo: toSourceMeta(sources[0]!) },
      dirty: true,
    };
  }),

  setActiveSourceId: (sourceId, opts) => set(state => {
    if (!state.project) return state;
    if (!state.project.sources.some(s => s.id === sourceId)) return state;
    if (opts?.preservePreview) {
      // Used by the cross-source sequence-playback path: swap the active
      // source so the preview / timeline / clip list move to the new clip's
      // home, but leave previewMode + selectedClipId alone so the
      // sequence keeps playing through the boundary.
      return { activeSourceId: sourceId };
    }
    return {
      activeSourceId: sourceId,
      // Switching sources via the UI implicitly returns to source-mode
      // playback for that source. Selected clip is cleared so the editor
      // doesn't keep showing a clip from a different source. Any in-
      // progress mark is dropped — its `in` time was in the previous
      // source's timeline and would otherwise commit a nonsense clip.
      selectedClipId: null,
      previewMode: { kind: 'source' },
      sequenceEditContext: null,
      marking: null,
    };
  }),
  addClip: (clip) => set(state => state.project ? ({
    project: { ...state.project, clips: [...state.project.clips, clip] },
    dirty: true,
    clipCreatedToken: state.clipCreatedToken + 1,
  }) : state),
  updateClip: (id, patch) => set(state => editSequenceClip(state, id, (state, id) => state.project ? ({
    project: { ...state.project, clips: state.project.clips.map(c => {
      if (c.id !== id) return c;
      return updateClipTiming(c, patch);
    }) },
    dirty: true,
  }) : state)),
  deleteClip: (id) => set(state => {
    if (!state.project) return state;
    const newSequence = state.project.sequence.filter(e => e.clipId !== id);
    const sequenceState = sequenceEntriesState(state, newSequence);
    const oldEntry = state.project.sequence[
      state.previewMode.kind === 'sequence' ? state.previewMode.index : -1
    ];
    const sequenceWasPlayingDeletedClip =
      state.previewMode.kind === 'sequence' && oldEntry?.clipId === id;

    let nextPreviewMode = sequenceState.previewMode ?? state.previewMode;
    if (
      (state.previewMode.kind === 'clip'
        || state.previewMode.kind === 'set-zoom'
        || state.previewMode.kind === 'track-marker'
        || state.previewMode.kind === 'record-zoom'
        || state.previewMode.kind === 'frame-reel')
      && state.previewMode.clipId === id
    ) {
      nextPreviewMode = { kind: 'source' };
    } else if (sequenceWasPlayingDeletedClip) {
      nextPreviewMode = { kind: 'source' };
    }

    return {
      ...sequenceState,
      project: pruneSequenceClips({ ...state.project, clips: state.project.clips.filter(c => c.id !== id), sequence: newSequence }),
      selectedClipId: state.selectedClipId === id ? null : sequenceState.selectedClipId,
      previewMode: nextPreviewMode,
      dirty: true,
    };
  }) ,
  duplicateClip: (id) => {
    const proj = get().project;
    if (!proj) return null;
    const orig = proj.clips.find(c => c.id === id);
    if (!orig) return null;
    const copy: Clip = {
      ...orig,
      id: newId(),
      name: `${orig.name} (copy)`,
      zoom: { ...orig.zoom },
      zoomPath: orig.zoomPath?.map(p => ({ ...p })),
      focusMarkers: orig.focusMarkers.map(m => ({ ...m, id: newMarkerId() })),
      ...(orig.reelFraming
        ? { reelFraming: { panPath: orig.reelFraming.panPath.map(p => ({ ...p })) } }
        : {}),
    };
    set({
      project: { ...proj, clips: [...proj.clips, copy] },
      dirty: true,
    });
    return copy.id;
  },
  selectClip: (id) => set(state => {
    if (id === null) {
      return { selectedClipId: null, sequenceEditContext: null, skillMarkingClipId: null, previewMode: { kind: 'source' } };
    }
    // Selecting a clip from a different source auto-switches the active
    // source — otherwise the preview would still be loaded with the wrong
    // video and the clip's in/out wouldn't make sense.
    const clip = state.project?.clips.find(c => c.id === id);
    const primaryId = state.project?.sources[0]?.id;
    const clipSourceId = clip?.sourceId ?? primaryId;
    const patch: Partial<State> = {
      selectedClipId: id,
      skillMarkingClipId: null,
      sequenceEditContext: null,
      previewMode: { kind: 'clip', clipId: id },
    };
    if (clipSourceId && clipSourceId !== state.activeSourceId) {
      patch.activeSourceId = clipSourceId;
    }
    return patch;
  }),
  viewSource: () => set({ selectedClipId: null, sequenceEditContext: null, skillMarkingClipId: null, previewMode: { kind: 'source' } }),
  setPreviewMode: (m) => set(state => ({ ...previewModeState(state, m), skillMarkingClipId: null })),
  replayToken: 0,
  replayClip: () => set(state => ({ replayToken: state.replayToken + 1 })),
  appendToSequence: (clipId) => set(state => state.project ? ({
    project: syncActiveSequence({ ...state.project, sequence: [...state.project.sequence, { clipId }] }),
    dirty: true,
    sequenceAppendToken: state.sequenceAppendToken + 1,
  }) : state),
  reorderSequence: (from, to) => set(state => {
    if (!state.project) return state;
    const length = state.project.sequence.length;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0
      || from >= length || to >= length || from === to) return state;
    const seq = [...state.project.sequence];
    const [moved] = seq.splice(from, 1);
    if (moved) seq.splice(to, 0, moved);
    return sequenceEntriesState(state, seq);
  }),
  removeFromSequence: (index) => set(state => {
    if (!state.project || !Number.isInteger(index) || index < 0 || index >= state.project.sequence.length) return state;
    const seq = state.project.sequence.filter((_, i) => i !== index);
    return sequenceEntriesState(state, seq);
  }),
  clearSequence: () => set(state => {
    if (!state.project) return state;
    if (state.project.sequence.length === 0) return state;
    return sequenceEntriesState(state, []);
  }),
  setSequenceBackingTrack: (track) => set(state => {
    if (!state.project) return state;
    const project = { ...state.project };
    if (track) {
      const next = { ...track };
      if (track.videoMomentSec !== project.sequenceBackingTrack?.videoMomentSec
        || (track.offsetSec === undefined && track.musicMomentSec === undefined)) delete next.sequenceAnchor;
      project.sequenceBackingTrack = next;
    }
    else delete project.sequenceBackingTrack;
    return { project: syncActiveSequence(project), dirty: true };
  }),
  setSequenceBrightness: (value) => set(state => {
    if (!state.project) return state;
    const project = { ...state.project };
    // Strip the field when set back to 0 / undefined so the saved project
    // file stays minimal — same pattern as togglePrimaryMarker.
    if (value === undefined || Math.abs(value) < 0.001) {
      delete project.sequenceBrightness;
    } else {
      project.sequenceBrightness = value;
    }
    return { project: syncActiveSequence(project), dirty: true };
  }),

  nudgeClipBoundary: (clipId, which, deltaSec) => set(state => editSequenceClip(state, clipId, (state, clipId) => {
    if (!state.project) return state;
    const clip = state.project.clips.find(c => c.id === clipId);
    if (!clip) return state;
    const dur = (resolveSource(state.project, clip.sourceId) ?? state.project.sourceVideo).duration;
    const MIN_LEN = 0.05;
    let newIn = clip.in;
    let newOut = clip.out;
    if (which === 'in') {
      newIn = Math.max(0, Math.min(clip.out - MIN_LEN, clip.in + deltaSec));
      if (newIn === clip.in) return state;
    } else {
      newOut = Math.max(clip.in + MIN_LEN, Math.min(dur, clip.out + deltaSec));
      if (newOut === clip.out) return state;
    }
    const seekTime = which === 'in' ? newIn : newOut;
    return {
      project: {
        ...state.project,
        clips: state.project.clips.map(c =>
          c.id === clipId ? updateClipTiming(c, { in: newIn, out: newOut }) : c
        ),
      },
      dirty: true,
      // Seek + pause so the user sees the exact frame at the new boundary
      // without leaving clip mode (don't go through requestSeek — that one
      // deselects the clip).
      seekRequest: { time: seekTime, token: (state.seekRequest?.token ?? 0) + 1 },
      pauseRequest: { token: (state.pauseRequest?.token ?? 0) + 1 },
    };
  })),

  addFocusMarker: (clipId, marker) => set(state => editSequenceClip(state, clipId, (state, clipId) => state.project ? ({
    project: {
      ...state.project,
      clips: state.project.clips.map(c =>
        c.id === clipId ? { ...c, focusMarkers: [...c.focusMarkers, marker] } : c
      ),
    },
    dirty: true,
  }) : state)),
  updateFocusMarker: (clipId, markerId, patch) => set(state => editSequenceClip(state, clipId, (state, clipId) => state.project ? ({
    project: {
      ...state.project,
      clips: state.project.clips.map(c =>
        c.id === clipId
          ? { ...c, focusMarkers: c.focusMarkers.map(m => m.id === markerId ? updateMarkerTiming(m, patch, c.in) : m) }
          : c
      ),
    },
    dirty: true,
  }) : state)),
  togglePrimaryMarker: (clipId, markerId) => set(state => editSequenceClip(state, clipId, (state, clipId) => {
    if (!state.project) return state;
    const clips = state.project.clips.map(c => {
      if (c.id !== clipId) return c;
      const target = c.focusMarkers.find(m => m.id === markerId);
      if (!target) return c;
      const willBePrimary = !target.primary;
      // Strip primary cleanly rather than writing `primary: false` so the
      // saved project file stays minimal.
      const focusMarkers = c.focusMarkers.map(m => {
        const next: FocusMarker = { ...m };
        delete next.primary;
        if (m.id === markerId && willBePrimary) next.primary = true;
        return next;
      });
      return { ...c, focusMarkers };
    });
    return { project: { ...state.project, clips }, dirty: true };
  })),
  setReelFraming: (clipId, framing) => set(state => editSequenceClip(state, clipId, (state, clipId) => {
    if (!state.project) return state;
    const clips = state.project.clips.map(c => {
      if (c.id !== clipId) return c;
      const next = updateClipTiming(c, { reelFraming: framing });
      if (framing) next.reelFraming = framing;
      else delete next.reelFraming;
      return next;
    });
    return { project: { ...state.project, clips }, dirty: true };
  })),
  deleteFocusMarker: (clipId, markerId) => set(state => editSequenceClip(state, clipId, (state, clipId) => {
    if (!state.project) return state;
    let nextMode = state.previewMode;
    if (state.previewMode.kind === 'track-marker' && state.previewMode.markerId === markerId) {
      nextMode = { kind: 'clip', clipId };
    }
    return {
      project: {
        ...state.project,
        clips: state.project.clips.map(c =>
          c.id === clipId
            ? { ...c, focusMarkers: c.focusMarkers.filter(m => m.id !== markerId) }
            : c
        ),
      },
      previewMode: nextMode,
      dirty: true,
    };
  })),

  addBookmark: (time, player) => set(state => {
    if (!state.project) return state;
    // Attach the active source's id only when the project has multiple
    // sources — keeps single-source bookmark files clean and lets old
    // projects continue to round-trip as v1.
    const sourceId = state.project.sources.length > 1
      ? state.activeSourceId ?? undefined
      : undefined;
    return {
      project: {
        ...state.project,
        bookmarks: [
          ...state.project.bookmarks,
          {
            id: newBookmarkId(),
            time: Math.max(0, time),
            createdAt: Date.now(),
            ...(player ? { playerId: player.id, playerName: player.name } : {}),
            ...(sourceId ? { sourceId } : {}),
          },
        ],
      },
      dirty: true,
    };
  }),
  updateBookmark: (id, patch) => set(state => state.project ? ({
    project: {
      ...state.project,
      bookmarks: state.project.bookmarks.map(b => b.id === id ? { ...b, ...patch } : b),
    },
    dirty: true,
  }) : state),
  deleteBookmark: (id) => set(state => state.project ? ({
    project: { ...state.project, bookmarks: state.project.bookmarks.filter(b => b.id !== id) },
    dirty: true,
    ...(state.previewMode.kind === 'bookmarks' && state.previewMode.bookmarkIds[state.previewMode.index] === id
      ? { previewMode: { kind: 'source' as const }, pauseRequest: { token: (state.pauseRequest?.token ?? 0) + 1 } }
      : {}),
  }) : state),

  seekRequest: null,
  requestSeek: (time) => set(state => ({
    skillMarkingClipId: null,
    selectedClipId: null,
    sequenceEditContext: null,
    previewMode: { kind: 'source' },
    seekRequest: { time: Math.max(0, time), token: (state.seekRequest?.token ?? 0) + 1 },
  })),

  skipRequest: null,
  requestSkip: (delta) => set(state => ({
    skipRequest: { delta, token: (state.skipRequest?.token ?? 0) + 1 },
  })),

  pauseRequest: null,
  requestPause: () => set(state => ({
    pauseRequest: { token: (state.pauseRequest?.token ?? 0) + 1 },
  })),

  marking: null,
  startMarking: (time) => set(state => {
    if (!state.project) return state;
    const src = state.project.sources.find(s => s.id === state.activeSourceId)
      ?? state.project.sources[0]
      ?? null;
    if (!src) return state;
    const t = Math.max(0, Math.min(src.duration, time));
    return { marking: { in: t, out: null } };
  }),
  endMarking: (time) => {
    const state = get();
    if (!state.project) return;
    if (!state.marking) return;
    const src = state.project.sources.find(s => s.id === state.activeSourceId)
      ?? state.project.sources[0]
      ?? null;
    if (!src) return;
    const t = Math.max(0, Math.min(src.duration, time));
    const inT = Math.min(state.marking.in, t);
    const outT = Math.max(state.marking.in, t);
    // Below the 50ms floor we just discard the mark — a tap on Start
    // immediately followed by End shouldn't drop a phantom 1-frame clip.
    if (outT - inT < 0.05) {
      set({ marking: null });
      return;
    }
    // sourceId is stamped only when the project has multiple sources, so
    // single-source projects keep their v1 round-trip clean.
    const sourceId = state.project.sources.length > 1 ? src.id : undefined;
    const newId = 'clip_' + Math.random().toString(36).slice(2, 10);
    state.addClip({
      id: newId,
      name: `Untitled clip ${state.project.clips.length + 1}`,
      in: inT, out: outT, speed: 1,
      zoom: { x: 0, y: 0, width: src.width, height: src.height },
      focusMarkers: [],
      ...(sourceId ? { sourceId } : {}),
    });
    state.selectClip(newId);
    set({ marking: null });
  },
  cancelMarking: () => set({ marking: null }),

  activeRun: null,
  exportLabel: null,
  exportResult: null,
  startRun: (runId) => set({ activeRun: { runId, phase: 'rendering-part', percent: 0, currentItem: 1, totalItems: 1 }, exportResult: null }),
  setProgress: (p) => set(state => state.activeRun && state.activeRun.runId === p.runId
    ? { activeRun: { ...state.activeRun, ...p } } : state),
  setExportResult: (r) => set({ exportResult: r }),
  clearRun: () => set({ activeRun: null, exportResult: null }),
}));
