import React, { useEffect, useRef, useState } from 'react';
import { useProjectStore } from '../state/projectStore';
import { useSettings } from '../state/settings';
import { previewClock } from '../state/previewClock';
import { bookmarkRange } from '../state/bookmarkPlayback';
import type { Clip } from '../../shared/types';
import { presentationDuration, presentationElapsed } from '../../shared/skillReplay';

function fmtTime(s: number): string {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = (s % 60).toFixed(1);
  return `${m}:${sec.padStart(4, '0')}`;
}

// Slim custom transport bar that replaces the native <video controls>. Sits
// at the bottom of the preview, fades into the picture, and adapts its scrub
// range to whatever's playing — full source in source mode, clip range in
// clip / sequence mode — so the dot reflects the user's mental model rather
// than the underlying source seconds.
export function TransportBar({ videoRef, playbackClip, onTogglePlay, presentationClip, playingReplay = false, onSeekPresentation }: {
  videoRef: React.RefObject<HTMLVideoElement>; playbackClip?: Clip | null; onTogglePlay?: () => void;
  presentationClip?: Clip | null; playingReplay?: boolean; onSeekPresentation?: (elapsed: number) => void;
}) {
  const project = useProjectStore(s => s.project);
  const previewMode = useProjectStore(s => s.previewMode);
  const activeSourceId = useProjectStore(s => s.activeSourceId);
  const requestSkip = useProjectStore(s => s.requestSkip);
  const requestPause = useProjectStore(s => s.requestPause);
  const marking = useProjectStore(s => s.marking);
  const startMarking = useProjectStore(s => s.startMarking);
  const endMarking = useProjectStore(s => s.endMarking);
  const cancelMarking = useProjectStore(s => s.cancelMarking);
  const skipSeconds = useSettings(s => s.skipSeconds);

  // Start / End clip buttons live in the transport bar (rather than a
  // separate timeline strip). Marking state is global on the store so the
  // [ / ] / Escape keyboard handlers in App.tsx share the same source of
  // truth. End clip pulses while marking is active to draw the eye.
  const isMarking = marking !== null;
  function onStartClip() { startMarking(previewClock.currentTime); }
  function onEndClip() {
    endMarking(previewClock.currentTime);
    // Pause so the playhead settles on the moment the user just marked —
    // same behaviour as the legacy `]` keyboard shortcut.
    requestPause();
  }

  const [isPlaying, setIsPlaying] = useState(false);
  const [tickTime, setTickTime] = useState(0);
  const scrubRef = useRef<HTMLDivElement>(null);

  // Track play/pause so the toggle button shows the right glyph.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    setIsPlaying(!v.paused);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    return () => {
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, [project?.sourceVideo.path]);

  // rAF poll of currentTime — same trick the rest of the app uses for the
  // playhead. Cheap because setTickTime with the same value is a no-op.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) setTickTime(v.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!project) return null;

  const activeClip = playbackClip ?? (() => {
    if (previewMode.kind === 'clip'
      || previewMode.kind === 'set-zoom'
      || previewMode.kind === 'track-marker') {
      return project.clips.find(c => c.id === previewMode.clipId) ?? null;
    }
    if (previewMode.kind === 'sequence') {
      const entry = project.sequence[previewMode.index];
      return entry ? project.clips.find(c => c.id === entry.clipId) ?? null : null;
    }
    return null;
  })();

  // For source-mode scrubbing, the scrubber's range is the ACTIVE source's
  // duration, not the project primary's — multi-source projects let the
  // scrubber follow whichever source is currently loaded.
  const activeSourceDuration = (
    project.sources.find(s => s.id === activeSourceId)
    ?? project.sources[0]
    ?? project.sourceVideo
  ).duration;
  const activeBookmark = bookmarkRange(project, previewMode);
  const rangeStart = activeClip ? activeClip.in : activeBookmark?.start ?? 0;
  const rangeEnd = activeClip ? activeClip.out : activeBookmark?.end ?? activeSourceDuration;
  const fullPresentation = presentationClip && onSeekPresentation;
  const rangeDuration = Math.max(0.0001, fullPresentation ? presentationDuration(presentationClip) : rangeEnd - rangeStart);
  const localTime = Math.max(0, Math.min(rangeDuration, fullPresentation
    ? presentationElapsed(presentationClip, tickTime, playingReplay) : tickTime - rangeStart));
  const pct = (localTime / rangeDuration) * 100;

  function togglePlay() {
    if (onTogglePlay) { onTogglePlay(); return; }
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }

  function seekToFrac(frac: number) {
    const v = videoRef.current;
    if (!v) return;
    const localT = Math.max(0, Math.min(rangeDuration, frac * rangeDuration));
    if (fullPresentation) onSeekPresentation(localT);
    else v.currentTime = rangeStart + localT;
  }

  function onScrubDown(e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    const seek = (clientX: number) => {
      const el = scrubRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
      seekToFrac(x / rect.width);
    };
    seek(e.clientX);
    const onMove = (ev: MouseEvent) => seek(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  return (
    <div
      className="transport-bar"
      onMouseDown={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}>
      {!isMarking ? (
        <button
          className="transport-btn transport-clip-btn"
          onClick={onStartClip}
          title="Mark the start of a clip at the current playhead (shortcut: [)">
          [ Start clip
        </button>
      ) : (
        <>
          <button
            className="transport-btn transport-clip-btn is-active"
            onClick={onEndClip}
            title="Mark the end of the clip and save it (shortcut: ])">
            End clip ]
          </button>
          <button
            className="transport-btn"
            onClick={cancelMarking}
            title="Discard the in-progress clip (Esc)">
            ×
          </button>
        </>
      )}
      <button
        className="transport-btn play-btn"
        onClick={togglePlay}
        title={isPlaying ? 'Pause' : previewMode.kind === 'clip' && project.clips.find(c => c.id === previewMode.clipId)?.skillMoment?.enabled
          ? 'Play full clip + skill replay' : 'Play'}>
        {isPlaying ? '⏸' : '▶'}
      </button>
      <button
        className="transport-btn"
        onClick={() => requestSkip(-skipSeconds)}
        title={`Skip back ${skipSeconds}s (← arrow)`}>
        −{skipSeconds}s
      </button>
      <button
        className="transport-btn"
        onClick={() => requestSkip(+skipSeconds)}
        title={`Skip forward ${skipSeconds}s (→ arrow)`}>
        +{skipSeconds}s
      </button>
      <div
        ref={scrubRef}
        className="scrub-wrap"
        onMouseDown={onScrubDown}
        title={activeClip || activeBookmark ? 'Scrub within this clip' : 'Scrub the source video'}>
        <div className="scrub-track">
          <div className="scrub-progress" style={{ width: `${pct}%` }} />
          <div className="scrub-thumb" style={{ left: `${pct}%` }} />
        </div>
      </div>
      <span className="transport-time">{fmtTime(localTime)} / {fmtTime(rangeDuration)}</span>
    </div>
  );
}
