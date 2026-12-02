export interface SourceMeta {
  path: string;
  duration: number; // seconds
  width: number;
  height: number;
  fps: number;
}

// A source video entry within a multi-source project. Extends SourceMeta with
// a stable id (used by clips / bookmarks to reference their owning source)
// and an optional user-given name (defaults to the file basename in the UI).
export interface SourceVideo extends SourceMeta {
  id: string;
  name?: string;
}

export interface ZoomRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CameraView {
  cx: number; // centre in source pixels
  cy: number;
  zoom: number; // 1 = full source frame
}

export interface CameraPoint extends CameraView {
  t: number; // clip-relative source seconds, independent of playback speed
}

export interface FocusMarkerPathPoint {
  t: number;   // clip-relative seconds (0 = clip.in)
  cx: number;  // centre x in source pixels
  cy: number;  // centre y in source pixels
}

export interface FocusMarker {
  // Uncut timing retained so adjusting a boundary back restores the recording.
  timingSource?: { clipIn: number; in: number; out: number; path?: FocusMarkerPathPoint[] };
  id: string;
  playerId?: string; // saved profile; label remains a snapshot for portable projects
  x: number;       // top-left in source pixels (used when path is empty)
  y: number;
  width: number;
  height: number;
  in: number;      // source-time seconds (within [clip.in, clip.out])
  out: number;
  color: string;   // ffmpeg/CSS colour name, e.g. 'yellow'
  // Outline shape. Defaults to 'rect' when undefined for back-compat with
  // projects saved before ovals existed.
  shape?: 'rect' | 'oval' | 'pitch';
  pitchOffsetX?: number; // source pixels, relative to estimated feet
  pitchOffsetY?: number;
  pitchOpacity?: number; // shaded pitch marker opacity, 0–1 (default 0.15)
  smoothing?: number; // additional smoothing window in seconds (0 = off)
  label?: string;  // optional caption rendered under the box (preview + export)
  labelScale?: number; // text-size multiplier, 0.1–1 (default 1)
  // Optional motion track. When present, the marker's centre is interpolated
  // along this path; x/y above are ignored. The list is sorted by t ascending.
  // Times are clip-relative (t=0 corresponds to clip.in).
  path?: FocusMarkerPathPoint[];
  // Optional flag identifying this marker as the driver for Instagram-format
  // export framing on multi-marker clips. At most one marker per clip should
  // have this set. When no marker is flagged, IG framing falls back to the
  // first marker.
  primary?: boolean;
}

// A single horizontal-pan sample for reel framing. The reel box is always
// vertically centred and square-sized (see computeReelFraming), so only the
// horizontal centre varies over time.
export interface ReelPanPoint {
  t: number;   // clip-relative seconds (0 = clip.in)
  cx: number;  // reel-box centre x in source pixels
}

// Direct reel (9:16) framing for a clip. When present it drives the Instagram
// export crop; when absent the reel is a static, centred slice. Replaces the
// old focus-marker-derived framing.
export interface ReelFraming {
  panPath: ReelPanPoint[]; // sorted by t ascending
  replayPanPath?: ReelPanPoint[]; // replay-relative source seconds
  replayIn?: number; // source time of the recorded replay's first frame
}

// Optional music track that plays over the exported clip. Volume is 0–1
// (≈ amplitude multiplier — 1 means the mp3's own level). muteSource hides
// the source video's own audio so the mp3 plays alone; below 1× speed the
// source is silenced regardless. The export always fades the final audio
// down to zero in its last fraction of a second.
export interface BackingTrack {
  sequenceAnchor?: { index: number; sourceTime: number; replay?: boolean };
  path: string;
  volume: number;
  muteSource: boolean;
  /** Music starts at this output time; negative values trim the song's start. */
  offsetSec?: number;
  videoMomentSec?: number;
  musicMomentSec?: number;
  fadeInSec?: number;
  durationSec?: number;
}

export interface SkillMoment {
  enabled: boolean;
  time: number;
  cx: number;
  cy: number;
}

export interface Clip {
  // Derived replay clock: source-relative seconds mapped to output seconds.
  timeMap?: { t: number; output: number }[];
  skillMoment?: SkillMoment;
  timingSource?: {
    zoom?: { in: number; path: CameraPoint[] };
    reel?: { in: number; framing: ReelFraming };
    music?: { in: number; out?: number; speed: number; skillMoment?: SkillMoment; track: BackingTrack };
  };
  id: string;
  name: string;
  in: number;
  out: number;
  speed: number;
  zoom: ZoomRect;
  zoomPath?: CameraPoint[]; // recorded camera; takes precedence over the fixed crop
  focusMarkers: FocusMarker[];
  backingTrack?: BackingTrack;
  // Per-clip luma offset. -0.5 = very dark, 0 = no change, +0.5 = very bright.
  // Stacks with Project.sequenceBrightness during sequence export. Optional
  // and undefined = no adjustment so old projects load unchanged.
  brightness?: number;
  // Owning source video. Optional for back-compat — undefined resolves to
  // `project.sources[0]`. New projects with multiple sources set this
  // explicitly; legacy single-source projects leave it undefined.
  sourceId?: string;
  // Direct reel-framing pan path. When set, the Instagram export pans the 9:16
  // crop horizontally along this path; when undefined the reel is centred.
  reelFraming?: ReelFraming;
}

export interface SequenceEntry {
  clipId: string;
  // Present after this occurrence has been given its own editable version.
  sourceClipId?: string;
}

export interface NamedSequence {
  id: string;
  name: string;
  entries: SequenceEntry[];
  backingTrack?: BackingTrack;
  brightness?: number;
}

export interface PlayerProfile {
  id: string;
  name: string;
  shortcut: string; // unique lowercase letter; B is reserved for general bookmarks
}

export interface Bookmark {
  id: string;
  starred?: boolean;
  promotedClipId?: string;
  time: number;       // source-time seconds
  label?: string;     // optional user-given name
  createdAt: number;  // ms epoch — used for stable ordering of same-time bookmarks
  playerId?: string;
  playerName?: string; // snapshot keeps the list readable if the profile is removed
  // Owning source video. Same back-compat rule as Clip.sourceId — undefined
  // resolves to `project.sources[0]`.
  sourceId?: string;
}

// Project shape (in-memory). On disk the project is serialised as either v1
// (single `sourceVideo`, no `sources`, no per-clip/bookmark `sourceId`s) or
// v2 (`sources` array, optional `sourceId`s). The in-memory shape always
// carries BOTH `sourceVideo` (a mirror of `sources[0]`) AND the canonical
// `sources` array, so existing read sites that say `project.sourceVideo`
// continue to compile and resolve to the primary source.
export interface Project {
  playbackPosition?: { time: number; sourceId?: string };
  version: 1 | 2;
  sourceVideo: SourceMeta;
  sources: SourceVideo[];
  clips: Clip[];
  sequence: SequenceEntry[];
  namedSequences?: NamedSequence[];
  activeSequenceId?: string;
  bookmarks: Bookmark[];
  // Sequence-wide backing track. Overrides every clip's own backing track when
  // exporting/previewing the sequence — the user picks one song for the whole
  // reel instead of per-segment music that would cut and restart at each clip
  // boundary. The export fades it down to zero at the very end.
  sequenceBackingTrack?: BackingTrack;
  // Sequence-wide brightness adjustment, applied on top of any per-clip
  // brightness during sequence export and preview. Same -0.5..+0.5 range
  // as Clip.brightness.
  sequenceBrightness?: number;
}

export type ExportPhase = 'rendering-part' | 'concatenating' | 'done' | 'error';

export interface ExportProgress {
  runId: string;
  phase: ExportPhase;
  currentItem: number; // 1-based
  totalItems: number;
  percent: number;     // 0–100 overall
  message?: string;
}

export interface ExportResult {
  ok: boolean;
  outputPath?: string;
  outputPaths?: string[];
  outputDirectory?: string;
  error?: string;
}

export type IpcChannel =
  | 'app:openSourceVideo'
  | 'app:saveProject'
  | 'app:loadProject'
  | 'app:exportClip'
  | 'app:exportSequence'
  | 'app:exportSequenceClips'
  | 'app:chooseExportDirectory'
  | 'app:cancelExport'
  | 'app:exportProgress'; // main → renderer

export interface OpenSourceVideoResult { source: SourceMeta | null; error?: string; }
export interface SaveProjectArgs { project: Project; suggestedPath?: string; }
export interface SaveProjectResult { ok: boolean; path?: string; error?: string; }
export interface LoadProjectResult {
  ok: boolean;
  path?: string;
  project?: Project;
  warnings?: string[];
  invalidClipIds?: string[];
  error?: string;
}
// Optional outro to append to every exported video. Centred on the source-
// resolution canvas, padded with black around it, and audio (if present)
// re-encoded so the concat demuxer accepts the part stream-copied.
export interface OutroSpec {
  path: string;
}

export type ExportFormat = 'standard' | 'instagram';

export interface ExportClipArgs {
  runId: string; clip: Clip; source: SourceMeta; outputPath: string;
  outro?: OutroSpec;
  format?: ExportFormat;            // default 'standard'
  instagramOutroPath?: string;      // optional; preferred over `outro` when format === 'instagram'
}
export interface ExportSequenceArgs {
  runId: string;
  clips: Clip[];
  sequence: SequenceEntry[];
  // Canonical sources array — one entry per source video the project knows
  // about. Per-clip rendering resolves each clip's `sourceId` against this
  // list. The output canvas (outro padding, concat normalisation) is sized
  // from sources[0]. For single-source projects this is just one entry.
  sources: SourceVideo[];
  outputPath: string;
  outro?: OutroSpec;
  format?: ExportFormat;
  instagramOutroPath?: string;
  sequenceBackingTrack?: BackingTrack;
  sequenceBrightness?: number;
}

export interface ExportSequenceClipsArgs {
  runId: string;
  clips: Clip[];
  sequence: SequenceEntry[];
  sources: SourceVideo[];
  directory: string;
  sequenceName: string;
  format: ExportFormat | 'both';
}

// "Paste a Veo link" flow: app fetches the page, scrapes the video URL,
// streams it to ~/Downloads, then probes it like any opened source.
export type VeoDownloadPhase = 'fetching-page' | 'downloading' | 'probing';
export interface VeoDownloadProgress {
  runId: string;
  phase: VeoDownloadPhase;
  bytesDownloaded: number;
  totalBytes: number | null; // null until Content-Length is known (or omitted)
  percent: number;           // 0–100; 0 while indeterminate
}
export interface DownloadVeoVideoArgs { runId: string; url: string; }
export interface VeoDownloadResult {
  ok: boolean;
  source?: SourceMeta;
  path?: string;
  error?: string;
}

// --- Licence ----------------------------------------------------------------

export type LicencePlatform = 'win' | 'mac' | 'linux';

export type LicenceStatus = 'comp' | 'active' | 'past_due';

export interface StoredLicence {
  token: string;
  validUntil: number;
  status: LicenceStatus;
}

// Renderer-facing snapshot. The token itself never crosses IPC.
export type LicenceState =
  | { kind: 'initialising' }
  | { kind: 'unlocked'; status: LicenceStatus; validUntil: number }
  // `error` carries the reason the previous attempt failed (network, malformed
  // response). The gate shows it under the Activate button so silent failures
  // can't happen.
  | { kind: 'needs_activation'; error?: string }
  // Brief state between click and the server returning a code. Surfaces as
  // "Requesting activation code…" so the user knows something is happening.
  | { kind: 'requesting_activation' }
  | { kind: 'activating'; code: string; activationUrl: string; expiresAt: number }
  | { kind: 'locked'; reason: string }
  | { kind: 'offline_locked' }
  // Encryption isn't available on this OS (e.g. headless Linux without a keyring).
  | { kind: 'unsupported' };

export interface ActivationStartedEvent {
  code: string;
  activationUrl: string;
  expiresAt: number;
}
