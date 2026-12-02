import React, { useEffect, useRef, useState } from 'react';
import type { Clip, FocusMarkerPathPoint, ReelPanPoint } from '../../shared/types';
import { useProjectStore } from '../state/projectStore';
import { useSettings } from '../state/settings';
import { smoothPath, decimatePath } from '../state/markerPosition';
import { clampPlayhead, frameStepSeconds, snapToFrame, keyToNudgeDelta } from '../state/playhead';
import { ReelFramingCapture } from '../state/reelFramingCapture';

// Reel-framing workflow (mirrors TrackMarkerOverlay, horizontal-only):
//   1) Mount in 'frame-reel' mode. Video paused at clip.in.
//   2) A 9:16 reel box follows the cursor X (vertically centred). The captured
//      square region is clear; the cropped-out sides are dimmed.
//   3) First click: record a starting pan point, play at the tracking rate,
//      sample cursor X every animation frame.
//   4) Continue through the optional skill replay. At the end (or second click),
//      save each section's framing, exit to clip mode and replay the full clip.
export function ReelFrameOverlay({
  clip, playbackClip, playingReplay = false, advanceToReplay, videoRef, sourceWidth, sourceHeight, displayWidth, displayHeight,
}: {
  clip: Clip;
  playbackClip?: Clip;
  playingReplay?: boolean;
  advanceToReplay?: () => boolean;
  videoRef: React.RefObject<HTMLVideoElement>;
  sourceWidth: number;
  sourceHeight: number;
  displayWidth: number;
  displayHeight: number;
}) {
  const setReelFraming = useProjectStore(s => s.setReelFraming);
  const setMode = useProjectStore(s => s.setPreviewMode);
  const replayClip = useProjectStore(s => s.replayClip);
  const fps = useProjectStore(s => s.project?.sources.find(source => source.id === s.activeSourceId)?.fps ?? s.project?.sourceVideo.fps ?? 30);
  const skipSeconds = useSettings(s => s.skipSeconds);
  const trackingRate = useSettings(s => s.trackingPlaybackRate);

  const ref = useRef<HTMLDivElement>(null);
  const recordingRef = useRef(false);
  const captureRef = useRef(new ReelFramingCapture());
  const segmentRef = useRef({ clip: playbackClip ?? clip, replay: playingReplay });
  segmentRef.current = { clip: playbackClip ?? clip, replay: playingReplay };
  const switchingRef = useRef(false);
  const replayInRef = useRef<number | undefined>();
  const mouseXRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const [phase, setPhase] = useState<'waiting-start' | 'recording' | 'done'>('waiting-start');
  const [sampleCount, setSampleCount] = useState(0);
  const [previewX, setPreviewX] = useState<number | null>(null);

  // Square capture side in source px → display px. The 9:16 reel box is taller
  // than the display (it bleeds off top/bottom = the black bars).
  const cropSide = Math.min(sourceWidth, sourceHeight);
  const boxDisplayW = (cropSide / sourceWidth) * displayWidth;
  const boxDisplayH = (cropSide / sourceHeight) * displayHeight; // = displayHeight for landscape
  const halfSrc = cropSide / 2;

  // Seek and pause on mount. Preview owns playback speed and muting.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    v.currentTime = clip.in;
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    if (!playingReplay || !recordingRef.current) return;
    const segment = playbackClip ?? clip;
    replayInRef.current = segment.in;
    switchingRef.current = false;
    const x = mouseXRef.current;
    if (x !== null) captureRef.current.append(true, segment, segment.in, toSourceCx(x));
  }, [playingReplay, playbackClip?.id]);

  // Nudge shortcuts during waiting-start only (self-removes once recording).
  useEffect(() => {
    if (phase !== 'waiting-start') return;
    function isTyping(): boolean {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
    }
    function onKey(e: KeyboardEvent) {
      if ((e.target as Element | null)?.closest('[data-moment-marker]')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTyping()) return;
      if (e.code === 'ArrowLeft' && !e.shiftKey) { e.preventDefault(); nudge(-skipSeconds); return; }
      if (e.code === 'ArrowRight' && !e.shiftKey) { e.preventDefault(); nudge(+skipSeconds); return; }
      const delta = keyToNudgeDelta(
        { code: e.code, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey },
        fps,
      );
      if (delta !== null) { e.preventDefault(); nudge(delta); }
    }
    document.addEventListener('keydown', onKey, { capture: true });
    return () => document.removeEventListener('keydown', onKey, { capture: true } as EventListenerOptions);
  }, [phase, skipSeconds, fps, clip.in, clip.out]);

  function nudge(delta: number) {
    const v = videoRef.current;
    if (!v) return;
    const target = snapToFrame(v.currentTime + delta, fps);
    v.currentTime = clampPlayhead(target, clip.in, clip.out);
  }

  function localX(e: { clientX: number }) {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(0, Math.min(displayWidth, e.clientX - r.left));
  }
  // Display x → source cx, clamped so the square slice stays inside the source.
  function toSourceCx(x: number) {
    const sx = (x / displayWidth) * sourceWidth;
    return Math.max(halfSrc, Math.min(sourceWidth - halfSrc, sx));
  }

  function appendSample(displayX: number, time?: number) {
    const v = videoRef.current;
    if (!v) return;
    const segment = segmentRef.current;
    if (captureRef.current.append(segment.replay, segment.clip, time ?? v.currentTime, toSourceCx(displayX))) {
      setSampleCount(captureRef.current.main.length + captureRef.current.replay.length);
    }
  }

  function rafLoop() {
    if (!recordingRef.current) return;
    const x = mouseXRef.current;
    if (x !== null && !switchingRef.current && !videoRef.current?.seeking) appendSample(x);
    rafRef.current = requestAnimationFrame(rafLoop);
  }

  function onClick(e: React.MouseEvent) {
    e.stopPropagation();
    const v = videoRef.current;
    if (!v) return;
    const x = localX(e);
    mouseXRef.current = x;
    if (phase === 'waiting-start') {
      captureRef.current = new ReelFramingCapture();
      switchingRef.current = false;
      replayInRef.current = undefined;
      appendSample(x);
      recordingRef.current = true;
      setPhase('recording');
      v.play().catch(() => {});
      rafRef.current = requestAnimationFrame(rafLoop);
    } else if (phase === 'recording') {
      appendSample(x);
      stopAndSave();
    }
  }

  function onMouseMove(e: React.MouseEvent) {
    const x = localX(e);
    mouseXRef.current = x;
    setPreviewX(x);
  }

  function stopAndSave() {
    const v = videoRef.current;
    if (v) v.pause();
    recordingRef.current = false;
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    setPhase('done');
    const capture = captureRef.current;
    const saved = capture.main.length >= 2;
    if (saved) {
      // Reuse the marker path smoothing/decimation helpers. They operate on
      // {t,cx,cy}; carry a constant cy through and drop it on the way out.
      const clean = (raw: ReelPanPoint[]) => {
        const asPoints: FocusMarkerPathPoint[] = raw.map(p => ({ t: p.t, cx: p.cx, cy: sourceHeight / 2 }));
        return decimatePath(smoothPath(asPoints)).map(p => ({ t: p.t, cx: p.cx }));
      };
      setReelFraming(clip.id, {
        ...clip.reelFraming, panPath: clean(capture.main),
        ...(capture.replay.length >= 2 ? { replayPanPath: clean(capture.replay), replayIn: replayInRef.current } : {}),
      });
    }
    setMode({ kind: 'clip', clipId: clip.id });
    if (saved) queueMicrotask(() => replayClip());
  }

  function cancel() {
    const v = videoRef.current;
    if (v) v.pause();
    recordingRef.current = false;
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    setMode({ kind: 'clip', clipId: clip.id });
  }

  // Continue the same framing pass through the appended replay before saving.
  useEffect(() => {
    if (phase !== 'recording') return;
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      if (!recordingRef.current || switchingRef.current || v.seeking) return;
      const segment = segmentRef.current;
      if (v.currentTime < segment.clip.out) return;
      const x = mouseXRef.current;
      if (x !== null) appendSample(x, segment.clip.out);
      if (!segment.replay && advanceToReplay) {
        v.pause();
        switchingRef.current = true;
        if (advanceToReplay()) return;
        switchingRef.current = false;
      }
      stopAndSave();
    };
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('ended', onTime);
    return () => { v.removeEventListener('timeupdate', onTime); v.removeEventListener('ended', onTime); };
  }, [phase, playbackClip?.id, advanceToReplay]);

  // Box left edge (display px), centred on the cursor and clamped to bounds.
  const boxLeft = previewX === null
    ? (displayWidth - boxDisplayW) / 2
    : Math.max(0, Math.min(displayWidth - boxDisplayW, previewX - boxDisplayW / 2));
  // The 9:16 reel outline is taller than the display; it extends symmetrically
  // beyond the top/bottom (the black-bar zones).
  const reelDisplayH = boxDisplayW * (1920 / 1080);
  const reelTop = (boxDisplayH - reelDisplayH) / 2;

  return (
    <div ref={ref}
      onClick={onClick}
      onMouseMove={onMouseMove}
      onMouseLeave={() => setPreviewX(null)}
      style={{ position: 'absolute', inset: 0, cursor: 'crosshair', overflow: 'hidden' }}>
      {/* Dim the cropped-out sides (left & right of the square capture). */}
      <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: boxLeft, background: 'rgba(0,0,0,0.55)', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', top: 0, bottom: 0, left: boxLeft + boxDisplayW, right: 0, background: 'rgba(0,0,0,0.55)', pointerEvents: 'none' }} />
      {/* The 9:16 reel outline (bleeds off top/bottom = black bars). */}
      <div style={{
        position: 'absolute', left: boxLeft, top: reelTop, width: boxDisplayW, height: reelDisplayH,
        border: '2px dashed rgba(255,255,255,0.8)', boxSizing: 'border-box', pointerEvents: 'none',
      }} />
      {/* The captured square (what's actually rendered, full height). */}
      <div style={{
        position: 'absolute', left: boxLeft, top: 0, width: boxDisplayW, height: boxDisplayH,
        border: '2px solid white', boxSizing: 'border-box', pointerEvents: 'none',
      }} />
      <div style={{
        position: 'absolute', top: 8, left: 8, right: 8,
        display: 'flex', justifyContent: 'space-between', gap: 8, pointerEvents: 'none',
      }}>
        <span style={{ background: 'rgba(0,0,0,0.7)', color: 'var(--text)', padding: '4px 10px', borderRadius: 3, fontSize: 12 }}>
          {phase === 'waiting-start' && `Click to frame the full clip, including its skill replay. Plays at ${trackingRate}× viewing speed.`}
          {phase === 'recording' && `Framing ${playingReplay ? 'skill replay' : 'main clip'}… keep the action in shot. Click to stop. (${sampleCount})`}
        </span>
      </div>
      {phase === 'waiting-start' && (
        <div onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}
          style={{ position: 'absolute', top: 40, left: 8, display: 'flex', gap: 4, zIndex: 5 }}>
          <button onClick={() => nudge(-skipSeconds)} title={`Skip back ${skipSeconds}s (←)`}>− {skipSeconds}s</button>
          <button onClick={() => nudge(-frameStepSeconds(fps))} title="Step back 1 frame (,)">◀</button>
          <button onClick={() => nudge(+frameStepSeconds(fps))} title="Step forward 1 frame (.)">▶</button>
          <button onClick={() => nudge(+skipSeconds)} title={`Skip forward ${skipSeconds}s (→)`}>+ {skipSeconds}s</button>
        </div>
      )}
      <div onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}
        style={{ position: 'absolute', bottom: 8, right: 8, display: 'flex', gap: 6 }}>
        <button onClick={cancel}>Cancel</button>
      </div>
    </div>
  );
}
