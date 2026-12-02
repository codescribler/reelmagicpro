import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { mediaFileUrl, musicGain } from '../../shared/musicTiming';
import { useProjectStore } from '../state/projectStore';
import { previewClock } from '../state/previewClock';
import { useSettings } from '../state/settings';
import { markerCentreAt } from '../state/markerPosition';
import { markerForDisplay } from '../../shared/pitchMarker';
import { clampPlayhead, snapToFrame } from '../state/playhead';
import { ZoomRegionOverlay } from './ZoomRegionOverlay';
import { TrackMarkerOverlay } from './TrackMarkerOverlay';
import { ReelFrameOverlay } from './ReelFrameOverlay';
import { DynamicZoomOverlay } from './DynamicZoomOverlay';
import { cameraCrop, clipCropAt } from '../../shared/dynamicZoom';
import type { CameraView } from '../../shared/types';
import { TransportBar } from './TransportBar';
import { resolveSource, resolveSourceForClip } from '../../shared/resolveSource';
import { useBookmarkPlayback } from './useBookmarkPlayback';
import { useSkillReplay } from './useSkillReplay';
import { presentationDuration, presentationElapsed, presentationSourceAt, skillPointFromPreview } from '../../shared/skillReplay';
import { clipPlaybackRate } from '../../shared/playbackTiming';
import { PlaybackIntent } from '../state/playbackIntent';

export function Preview() {
  const project = useProjectStore(s => s.project);
  const previewMode = useProjectStore(s => s.previewMode);
  const trackingRate = useSettings(s => s.trackingPlaybackRate);
  const setPreviewMode = useProjectStore(s => s.setPreviewMode);
  const activeSourceId = useProjectStore(s => s.activeSourceId);
  const setActiveSourceId = useProjectStore(s => s.setActiveSourceId);
  const skillMarkingClipId = useProjectStore(s => s.skillMarkingClipId);
  const skillRequest = useProjectStore(s => s.skillReplayRequest);
  const replayToken = useProjectStore(s => s.replayToken);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  // Re-render at video tick rate so focus markers can appear/disappear at
  // their in/out times. Held in state so the JSX re-runs the visibility
  // filter every tick.
  const [tickTime, setTickTime] = useState(0);
  const [liveCamera, setLiveCamera] = useState<CameraView>();
  const [presentationSeek, setPresentationSeek] = useState<{ key: string; time: number; replay: boolean; playing: boolean }>();
  const consumedPresentationSeek = useRef<typeof presentationSeek>();
  const playbackIntent = useRef(new PlaybackIntent());

  const seqIndex = previewMode.kind === 'sequence' ? previewMode.index : -1;

  const originalClip = (() => {
    if (!project) return null;
    if (previewMode.kind === 'clip'
      || previewMode.kind === 'set-zoom'
      || previewMode.kind === 'track-marker'
      || previewMode.kind === 'record-zoom'
      || previewMode.kind === 'frame-reel') {
      return project.clips.find(c => c.id === previewMode.clipId) ?? null;
    }
    if (previewMode.kind === 'sequence') {
      const entry = project.sequence[previewMode.index];
      if (!entry) return null;
      return project.clips.find(c => c.id === entry.clipId) ?? null;
    }
    return null;
  })();

  // Resolve the source actually loaded into the <video> element. Falls back
  // to the project primary for legacy single-source projects that never
  // populated activeSourceId yet (e.g. immediately after load, before the
  // store's setProject runs). Used for fit / clamp / dimension reads
  // throughout the rest of this component.
  const previewSource = resolveSource(project ?? { sources: [] }, activeSourceId ?? undefined)
    ?? project?.sourceVideo
    ?? null;

  const skillMarking = !!originalClip && skillMarkingClipId === originalClip.id
    && (previewMode.kind === 'clip' || previewMode.kind === 'sequence');
  const skillKey = `${previewMode.kind}:${originalClip?.id}:${seqIndex}:${replayToken}:${skillRequest?.token ?? 0}`;
  const { activeClip, playingReplay, replay: skillReplay, startReplay, selectReplay } = useSkillReplay(
    originalClip, previewSource, skillKey,
    !skillMarking && (previewMode.kind === 'clip' || previewMode.kind === 'sequence' || previewMode.kind === 'frame-reel'),
  );

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onPlay = () => playbackIntent.current.onPlay(v.paused);
    const onPause = () => playbackIntent.current.onPause(v.ended);
    playbackIntent.current.stop();
    onPlay();
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    return () => { v.removeEventListener('play', onPlay); v.removeEventListener('pause', onPause); };
  }, [previewSource?.path]);

  useLayoutEffect(() => {
    if (!containerRef.current || !previewSource) return;
    const c = containerRef.current;
    const update = () => {
      const sx = c.clientWidth / previewSource.width;
      const sy = c.clientHeight / previewSource.height;
      setFit(Math.max(0.0001, Math.min(sx, sy, 1)));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(c);
    return () => ro.disconnect();
  }, [previewSource?.width, previewSource?.height]);

  // Backing track active in the current preview. Clip mode reads from the
  // clip; sequence mode reads from the project-level track. Editing modes
  // (set-zoom / track-marker) leave the audio idle so they don't compete with
  // the marker-tracking video that plays at 0.5×.
  const seqBackingTrack = project?.sequenceBackingTrack ?? null;
  const isSequenceMode = previewMode.kind === 'sequence';
  const isPlaybackMode = previewMode.kind === 'clip' || isSequenceMode;
  const activeBackingTrack = isSequenceMode
    ? seqBackingTrack
    : (previewMode.kind === 'clip' ? originalClip?.backingTrack ?? null : null);
  const audioActive = !!activeBackingTrack && isPlaybackMode && !skillMarking;

  // Brightness preview. Clip-mode shows the clip's own brightness; sequence
  // mode stacks the per-clip and sequence brightness so the picture matches
  // what the export will produce. Source-mode previews the raw footage with
  // no adjustment, even if some clip has one set.
  const previewBrightness = (() => {
    if (!project || !isPlaybackMode || !activeClip) return 0;
    const clipB = activeClip.brightness ?? 0;
    const seqB = isSequenceMode ? (project.sequenceBrightness ?? 0) : 0;
    return clipB + seqB;
  })();
  // CSS filter takes a multiplier where 1 = no change. ffmpeg's eq=brightness
  // adds N to luma in normalised [-1, 1] space — approximated for preview as
  // 1+N (so +0.3 brightness ≈ filter: brightness(1.3)). Clamp to a sensible
  // non-negative range so the picture can't go negative.
  const cssBrightness = Math.max(0, 1 + previewBrightness);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    // One owner for playback speed: overlay mount effects must not compete
    // with clip playback or backing-track changes when entering tracking.
    const apply = () => {
      const tracking = previewMode.kind === 'track-marker' || previewMode.kind === 'frame-reel' || previewMode.kind === 'record-zoom';
      const clipRate = activeClip ? clipPlaybackRate(activeClip, v.currentTime - activeClip.in) : 1;
      const rate = skillMarking ? Math.min(0.25, activeClip?.speed ?? 1)
        : previewMode.kind === 'frame-reel' ? Math.max(0.1, trackingRate * clipRate)
        : tracking ? trackingRate : clipRate;
      if (Math.abs(v.playbackRate - rate) > 0.001) v.playbackRate = rate;
      v.muted = skillMarking || tracking || (!!activeClip && (activeClip.speed !== 1 || !!activeBackingTrack?.muteSource));
    };
    apply();
    v.addEventListener('loadedmetadata', apply);
    v.addEventListener('play', apply);
    let frame = 0;
    if (activeClip?.timeMap?.length) {
      const tick = () => { apply(); frame = requestAnimationFrame(tick); };
      frame = requestAnimationFrame(tick);
    }
    return () => {
      cancelAnimationFrame(frame);
      v.removeEventListener('loadedmetadata', apply);
      v.removeEventListener('play', apply);
    };
  }, [previewMode.kind, trackingRate, activeClip?.speed, activeClip?.id, activeClip?.timeMap,
    activeSourceId, seqIndex, activeBackingTrack?.muteSource, skillMarking]);

  // Seek to clip in-point when entering a new clip OR new sequence index
  // (even if it's the same clip id as the previous sequence entry).
  //
  // Multi-source twist: if the new clip belongs to a different source from
  // the one currently loaded into the <video> element, swap the active
  // source first (preserving previewMode so a sequence keeps playing across
  // the boundary). That swap re-renders with a new src; the effect re-fires
  // and we then wait for `loadedmetadata` before seeking, because setting
  // currentTime on a video that's still loading is a no-op in Chromium.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeClip || !project) return;

    const clipSource = resolveSourceForClip(project, activeClip);
    if (clipSource && clipSource.id !== activeSourceId) {
      setActiveSourceId(clipSource.id, { preservePreview: true });
      return; // The next effect run will see the matched source and seek.
    }

    let cancelled = false;
    const apply = () => {
      if (cancelled || !v || !activeClip) return;
      v.currentTime = activeClip.in;
      const explicitSeek = presentationSeek?.key === skillKey && presentationSeek !== consumedPresentationSeek.current;
      if (!explicitSeek && (previewMode.kind === 'sequence' || playingReplay)) {
        v.play().catch(() => {});
      }
    };
    if (v.readyState >= 1) {
      apply();
    } else {
      v.addEventListener('loadedmetadata', apply, { once: true });
    }
    return () => {
      cancelled = true;
      v.removeEventListener('loadedmetadata', apply);
    };
  }, [activeClip?.id, activeClip?.in, activeClip?.sourceId, previewMode.kind, seqIndex, activeSourceId, setActiveSourceId]);

  // A scrub position belongs to the full presentation, even where its source
  // frames repeat. Apply after the segment-change seek above and retain pause.
  useEffect(() => {
    const v = videoRef.current;
    const target = presentationSeek;
    if (!v || !activeClip || !target || target === consumedPresentationSeek.current
      || target.key !== skillKey || target.replay !== playingReplay) return;
    const source = project && resolveSourceForClip(project, activeClip);
    if (source && source.id !== activeSourceId) return;
    const apply = () => {
      consumedPresentationSeek.current = target;
      v.currentTime = Math.max(activeClip.in, Math.min(activeClip.out, target.time));
      if (target.playing) v.play().catch(() => {});
      else { playbackIntent.current.stop(); v.pause(); }
    };
    if (v.readyState >= 1) apply();
    else v.addEventListener('loadedmetadata', apply, { once: true });
    return () => v.removeEventListener('loadedmetadata', apply);
  }, [presentationSeek, skillKey, activeClip?.id, activeClip?.in, playingReplay, activeSourceId]);

  // Replay: rewind to clip.in and play. Triggered by the Replay button in the
  // clip editor incrementing replayToken.
  const consumedReplay = useRef(0);
  useEffect(() => {
    if (replayToken === 0 || replayToken === consumedReplay.current) return;
    const v = videoRef.current;
    if (!v || !activeClip) return;
    const source = project && resolveSourceForClip(project, activeClip);
    if (source && source.id !== activeSourceId) return;
    const play = () => {
      consumedReplay.current = replayToken;
      v.currentTime = activeClip.in;
      v.play().catch(() => {});
    };
    if (v.readyState >= 1) play();
    else v.addEventListener('loadedmetadata', play, { once: true });
    return () => v.removeEventListener('loadedmetadata', play);
  }, [replayToken, activeSourceId, activeClip?.id]);

  // Bookmark seek: when the user clicks a bookmark, the store flips into
  // source mode and bumps seekRequest.token. Jump the video to the requested
  // time, clamped to source duration.
  const seekRequest = useProjectStore(s => s.seekRequest);
  useEffect(() => {
    if (!seekRequest) return;
    const v = videoRef.current;
    if (!v || !previewSource) return;
    const seek = () => {
      v.currentTime = Math.max(0, Math.min(previewSource.duration, seekRequest.time));
      previewClock.currentTime = v.currentTime;
    };
    if (v.readyState >= 1) seek();
    else v.addEventListener('loadedmetadata', seek, { once: true });
    return () => v.removeEventListener('loadedmetadata', seek);
  }, [seekRequest?.token]);

  // Register bookmark playback after pending source seeks so metadata loading
  // cannot overwrite the first bookmark's in-point with an older seek.
  const activeBookmark = useBookmarkPlayback(videoRef);

  // Relative skip nudges. Single mechanism shared with the clip editor's
  // skip buttons via the store so both call-sites do the same thing. When an
  // active clip is in scope, clamp to its [in, out] so a frame-step or second-
  // step doesn't push past the clip boundary; otherwise clamp to source range.
  // snapToFrame keeps the playhead on the source-frame grid across many nudges.
  const skipRequest = useProjectStore(s => s.skipRequest);
  useEffect(() => {
    if (!skipRequest) return;
    const v = videoRef.current;
    if (!v || !previewSource) return;
    const target = snapToFrame(v.currentTime + skipRequest.delta, previewSource.fps);
    const lo = activeClip ? activeClip.in : activeBookmark?.start ?? 0;
    const hi = activeClip ? activeClip.out : activeBookmark?.end ?? previewSource.duration;
    v.currentTime = clampPlayhead(target, lo, hi);
  }, [skipRequest?.token]);

  // External pause requests. The timeline's "Set out (from preview)" button
  // uses this so the playhead actually rests on the moment that was marked.
  const pauseRequest = useProjectStore(s => s.pauseRequest);
  useEffect(() => {
    if (!pauseRequest) return;
    playbackIntent.current.stop();
    videoRef.current?.pause();
  }, [pauseRequest?.token]);

  // Only playback can advance a segment; a paused scrub retains its final frame.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeClip || !project || previewMode.kind === 'frame-reel') return;
    function onTime() {
      if (!v || !activeClip || !project) return;
      if (!playbackIntent.current.canAdvance(v)) return;
      if (v.currentTime >= activeClip.out) {
        if (!playingReplay && skillReplay && !skillMarking && !v.seeking && (!v.paused || v.ended)
          && (previewMode.kind === 'clip' || previewMode.kind === 'sequence')) {
          playbackIntent.current.stop();
          v.pause();
          startReplay();
          return;
        }
        if (previewMode.kind === 'sequence') {
          const next = previewMode.index + 1;
          if (next < project.sequence.length) {
            setPreviewMode({ kind: 'sequence', index: next });
          } else {
            playbackIntent.current.stop();
            v.pause();
            // Retain the last sequence occurrence and its edit context while
            // paused; changing modes here would seek back to the clip's start.
          }
        } else {
          playbackIntent.current.stop();
          v.pause();
          if (v.currentTime > activeClip.out + 0.001) v.currentTime = activeClip.out;
        }
      }
    }
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('ended', onTime);
    return () => {
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('ended', onTime);
    };
  }, [activeClip?.id, activeClip?.in, activeClip?.out, previewMode.kind, seqIndex, project, setPreviewMode,
    playingReplay, skillReplay, skillMarking, startReplay]);

  // Keep the <video> element from holding keyboard focus. Clicking native
  // controls (play, pause, scrub) focuses something inside the video's shadow
  // DOM, and Chromium swallows keydown events from there before they reach
  // our document-level capture listeners — the symptom is "press play, then
  // [ / ] / B do nothing until you click off the video." Blurring on play /
  // pause / focusin keeps focus on the body so shortcuts always fire.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const drop = () => {
      // Defer one frame: the focus has often just moved into the shadow DOM
      // synchronously with the click, and a same-tick blur can be ignored.
      requestAnimationFrame(() => v.blur());
    };
    v.addEventListener('play', drop);
    v.addEventListener('pause', drop);
    v.addEventListener('focusin', drop);
    return () => {
      v.removeEventListener('play', drop);
      v.removeEventListener('pause', drop);
      v.removeEventListener('focusin', drop);
    };
  }, [project?.sourceVideo.path]);

  // Mirror the playhead into the shared previewClock so the Timeline's
  // "Set in / Set out from preview" buttons can read the current time, and
  // drive a state update so focus markers re-evaluate visibility / position.
  //
  // We use a continuous requestAnimationFrame loop instead of the video's
  // 'timeupdate' event because timeupdate fires at only ~4-30 Hz, which makes
  // a marker moving along a recorded path look jerky. rAF gives 60+ Hz, and
  // React skips re-renders when setTickTime is called with the same value, so
  // there's no cost while the video is paused.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      previewClock.currentTime = v.currentTime;
      setTickTime(v.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [project?.sourceVideo.path]);

  // Set / clear the backing-track audio element's src and volume in response
  // to backing-track changes. Separate from the play/pause sync below so the
  // sync effect doesn't tear down when the user merely drags the volume
  // slider while a clip is playing.
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (audioActive && activeBackingTrack) {
      const url = mediaFileUrl(activeBackingTrack.path);
      if (a.src !== url) a.src = url;
      a.volume = 0; // The timing loop applies the envelope when metadata is ready.
    } else {
      a.pause();
      a.removeAttribute('src');
      a.load();
    }
  }, [audioActive, activeBackingTrack?.path]);

  // Refs to the latest project / preview-mode / activeClip so the sync effect
  // below can read current values without having to tear down + rebuild on
  // every sequence-index change. Critical for sequence playback: re-attaching
  // listeners between clips would chop the audio at every boundary.
  const projectRef = useRef(project);
  const previewModeRef = useRef(previewMode);
  const activeClipRef = useRef(activeClip);
  const originalClipRef = useRef(originalClip);
  const playingReplayRef = useRef(playingReplay);
  projectRef.current = project;
  previewModeRef.current = previewMode;
  activeClipRef.current = activeClip;
  originalClipRef.current = originalClip;
  playingReplayRef.current = playingReplay;
  previewClock.skillReplay = playingReplay;
  const backingTrackRef = useRef(activeBackingTrack);
  backingTrackRef.current = activeBackingTrack;

  // Mirror the video's play / pause / seek into the backing-track audio.
  // The audio always plays at 1× wall-clock; the video plays at clip.speed.
  // For clip mode, audio position = (video.currentTime - clip.in) / speed.
  // For sequence mode, add the wall-clock-equivalent duration of every
  // earlier clip so the music spans the whole reel continuously.
  useEffect(() => {
    if (!audioActive) return;
    const v = videoRef.current;
    const a = audioRef.current;
    if (!v || !a) return;

    function computeAudioTime(): number {
      const proj = projectRef.current;
      const pm = previewModeRef.current;
      const ac = activeClipRef.current;
      if (!v || !proj || !ac) return 0;
      let elapsed = 0;
      if (pm.kind === 'sequence') {
        for (let i = 0; i < pm.index; i++) {
          const entry = proj.sequence[i];
          if (!entry) continue;
          const c = proj.clips.find(cl => cl.id === entry.clipId);
          if (c) elapsed += presentationDuration(c);
        }
      }
      elapsed += Math.max(0, presentationElapsed(originalClipRef.current ?? ac, v.currentTime, playingReplayRef.current));
      return elapsed;
    }
    let previousOffset: number | undefined;
    function syncAudioTime(force = false) {
      const track = backingTrackRef.current;
      if (!a || !v || !track || !Number.isFinite(a.duration)) return;
      const elapsed = computeAudioTime();
      const target = elapsed - (track.offsetSec ?? 0);
      const offsetChanged = previousOffset !== (track.offsetSec ?? 0);
      previousOffset = track.offsetSec ?? 0;
      const proj = projectRef.current;
      const ac = activeClipRef.current;
      const duration = previewModeRef.current.kind === 'sequence' && proj
        ? proj.sequence.reduce((sum, entry) => {
          const c = proj.clips.find(cl => cl.id === entry.clipId);
          return sum + (c ? presentationDuration(c) : 0);
        }, 0)
        : originalClipRef.current ? presentationDuration(originalClipRef.current) : 0;
      a.volume = musicGain({ ...track, durationSec: a.duration }, elapsed, duration);
      if (target < 0 || target >= a.duration || elapsed >= duration) {
        a.pause();
        return;
      }
      // Only correct meaningful drift — assigning currentTime every frame
      // produces audible clicks in Chromium.
      if (force || offsetChanged || Math.abs(a.currentTime - target) > 0.15) {
        a.currentTime = target;
      }
      if (!v.paused && !v.seeking && a.paused) a.play().catch(() => {});
    }
    function onPlay() {
      if (!a) return;
      syncAudioTime(true);
    }
    function onPause() { a?.pause(); }
    function onSeeked() { syncAudioTime(true); }

    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('seeked', onSeeked);
    a.addEventListener('loadedmetadata', onSeeked);
    let frame = 0;
    const tick = () => { syncAudioTime(); frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    // If the video happens to already be playing when audio activates, kick
    // off audio immediately rather than waiting for the next play event.
    if (!v.paused) {
      syncAudioTime();
    } else {
      syncAudioTime();
    }
    return () => {
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('seeked', onSeeked);
      a.removeEventListener('loadedmetadata', onSeeked);
      cancelAnimationFrame(frame);
      a.pause();
    };
  }, [audioActive, activeBackingTrack?.path]);

  if (!project || !previewSource) return <span className="dim">Open a video to begin</span>;

  const sw = previewSource.width;
  const sh = previewSource.height;
  const dw = sw * fit;
  const dh = sh * fit;

  const isSetZoom = previewMode.kind === 'set-zoom';
  const isTrackMarker = previewMode.kind === 'track-marker';
  const isFrameReel = previewMode.kind === 'frame-reel';
  const isRecordZoom = previewMode.kind === 'record-zoom';
  // set-zoom and track-marker interact with the FULL source frame, so the zoom
  // transform is suspended for them. Reel framing pans within the ZOOMED frame
  // (reels apply the focus-box zoom), so it KEEPS the zoom transform applied —
  // what you frame is the post-zoom picture that gets exported.
  const suspendZoom = isSetZoom || isTrackMarker;
  // Any overlay mode hides the play/scrub affordances so the overlay owns the
  // picture surface.
  const isOverlayMode = suspendZoom || isFrameReel || isRecordZoom;

  let zoomTransform = '';
  let zoomFactor = 1;
  if (activeClip && !suspendZoom) {
    const z = isRecordZoom
      ? cameraCrop(liveCamera ?? { cx: sw / 2, cy: sh / 2, zoom: 1 }, previewSource)
      : clipCropAt(activeClip, previewSource, Math.max(0, tickTime - activeClip.in));
    const fullFrame = z.x === 0 && z.y === 0 && z.width === sw && z.height === sh;
    if (!fullFrame) {
      const sx = sw / z.width;
      const sy = sh / z.height;
      const tx = -z.x * fit;
      const ty = -z.y * fit;
      zoomTransform = `scale(${sx}, ${sy}) translate(${tx}px, ${ty}px)`;
      zoomFactor = sx;
    }
  }
  const isZoomed = zoomFactor > 1.001;

  // Markers visible at the current playhead. In clip / sequence mode the
  // playhead is the video's currentTime in source seconds. In editing modes
  // we hide markers.
  const visibleMarkers = (() => {
    if (!activeClip || suspendZoom || isRecordZoom) return [];
    return activeClip.focusMarkers.filter(m => m.in < m.out && tickTime >= m.in && tickTime <= m.out);
  })();
  const clipRelT = activeClip ? Math.max(0, tickTime - activeClip.in) : 0;

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused && previewMode.kind === 'clip' && originalClip && skillReplay && !skillMarking) {
      useProjectStore.getState().playFullClip(originalClip.id);
    } else if (v.paused) {
      if (activeClip && v.currentTime >= activeClip.out - 0.05) {
        if (playingReplay) { seekPresentation(0, true); return; }
        v.currentTime = activeClip.in;
      }
      v.play().catch(() => {});
    } else { playbackIntent.current.stop(); v.pause(); }
  }

  function captureSkill(e: React.MouseEvent<HTMLDivElement>) {
    if (!skillMarking || !originalClip || !previewSource || !videoRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const time = videoRef.current.currentTime;
    const point = skillPointFromPreview(originalClip, previewSource, time,
      (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
    useProjectStore.getState().markSkillMoment(originalClip.id, time, point.cx, point.cy);
  }

  function seekPresentation(elapsed: number, play?: boolean) {
    if (!originalClip || !videoRef.current) return;
    const target = presentationSourceAt(originalClip, elapsed);
    const playing = play ?? !videoRef.current.paused;
    selectReplay(target.replay);
    setPresentationSeek({ key: skillKey, ...target, playing });
  }

  return (
    <div ref={containerRef} style={{
      width: '100%', height: '100%',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <div style={{
        position: 'relative',
        width: dw, height: dh,
        overflow: 'hidden',
        background: 'black',
      }}>
        <video
          ref={videoRef}
          onPlay={() => window.dispatchEvent(new Event('reelmagic:video-play'))}
          src={`file://${previewSource.path}`}
          style={{
            position: 'absolute', top: 0, left: 0,
            width: dw, height: dh,
            transformOrigin: '0 0',
            transform: zoomTransform,
            filter: cssBrightness !== 1 ? `brightness(${cssBrightness})` : undefined,
          }}
        />
        {/* Backing-track audio. src is set imperatively by the sync effect
            so React doesn't reload the element every time the clip changes
            (which would chop sequence-mode music at each boundary). */}
        <audio ref={audioRef} preload="auto" style={{ display: 'none' }} />
        {/* Focus marker overlays — same transform as the video so they stay
            anchored to the source pixels they were placed on, and inherit the
            zoom transform too. */}
        {visibleMarkers.length > 0 && (
          <div style={{
            position: 'absolute', top: 0, left: 0,
            width: dw, height: dh,
            transformOrigin: '0 0',
            transform: zoomTransform,
            pointerEvents: 'none',
          }}>
            {visibleMarkers.map(markerForDisplay).map(m => {
              const { cx, cy } = markerCentreAt(m, clipRelT);
              const left = (cx - m.width / 2) * fit;
              const top = (cy - m.height / 2) * fit;
              const w = m.width * fit;
              const h = m.height * fit;
              const isOval = m.shape === 'oval' || m.shape === 'pitch';
              const outlineStyle: React.CSSProperties = isOval
                ? {
                  position: 'absolute',
                  left, top, width: w, height: h,
                  border: m.shape === 'pitch' ? 'none' : `3px solid ${m.color}`,
                  background: m.shape === 'pitch' ? `radial-gradient(ellipse closest-side, ${m.color} 65%, transparent 100%)` : undefined,
                  opacity: m.shape === 'pitch' ? (m.pitchOpacity ?? 0.15) : 1,
                  borderRadius: '50%',
                  boxSizing: 'border-box',
                }
                : {
                  position: 'absolute',
                  left, top, width: w, height: h,
                  borderTop: `1px solid ${m.color}`,
                  borderLeft: `1px solid ${m.color}`,
                  borderRight: `1px solid ${m.color}`,
                  borderBottom: `4px solid ${m.color}`,
                  boxSizing: 'border-box',
                };
              return (
                <React.Fragment key={m.id}>
                  <div style={outlineStyle} />
                  {m.label && (
                    <div style={{
                      position: 'absolute',
                      left: left + w / 2,
                      top: top + h + 4 * (m.labelScale ?? 1),
                      transform: 'translateX(-50%)',
                      background: 'rgba(0,0,0,0.7)',
                      color: m.color,
                      padding: `${2 * (m.labelScale ?? 1)}px ${8 * (m.labelScale ?? 1)}px`,
                      borderRadius: 3 * (m.labelScale ?? 1),
                      fontSize: (13 * fit + 8) * (m.labelScale ?? 1),
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      pointerEvents: 'none',
                    }}>{m.label}</div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}
        {/* Click anywhere on the picture to play/pause. Stays under the
            transport bar (lower z-index) so transport buttons keep their own
            click handling. Hidden in set-zoom / track-marker so those modes
            keep the picture as a drawing surface. */}
        {!isOverlayMode && (
          <div
            onClick={skillMarking ? captureSkill : togglePlay}
            style={{ cursor: skillMarking ? 'crosshair' : undefined }}
            title={skillMarking ? 'Left-click the skill at the moment it happens' : 'Click to play/pause'}
            className="play-overlay"
          />
        )}
        {(skillMarking || playingReplay) && <div style={{ position: 'absolute', top: 10, left: 10,
          zIndex: 10, padding: '6px 10px', borderRadius: 4, background: 'rgba(0,0,0,0.8)',
          color: '#f2c14e', fontSize: 12, pointerEvents: 'none' }} role="status">
          {skillMarking ? '✦ ¼× · Left-click the skill · Esc cancels' : '↻ SKILL REPLAY'}
        </div>}
        {isZoomed && !isOverlayMode && (
          <div className="zoom-indicator">
            {zoomFactor.toFixed(1)}× zoom
          </div>
        )}
        {isSetZoom && previewMode.kind === 'set-zoom' && (
          <ZoomRegionOverlay
            clipId={previewMode.clipId}
            sourceWidth={sw}
            sourceHeight={sh}
            displayWidth={dw}
            displayHeight={dh}
          />
        )}
        {isTrackMarker && previewMode.kind === 'track-marker' && activeClip && (
          <TrackMarkerOverlay
            clip={activeClip}
            markerId={previewMode.markerId}
            videoRef={videoRef}
            sourceWidth={sw}
            sourceHeight={sh}
            displayWidth={dw}
            displayHeight={dh}
          />
        )}
        {isFrameReel && previewMode.kind === 'frame-reel' && activeClip && originalClip && (
          <ReelFrameOverlay
            clip={originalClip}
            playbackClip={activeClip}
            playingReplay={playingReplay}
            advanceToReplay={() => {
              if (!skillReplay || playingReplay) return false;
              startReplay();
              return true;
            }}
            videoRef={videoRef}
            sourceWidth={sw}
            sourceHeight={sh}
            displayWidth={dw}
            displayHeight={dh}
          />
        )}
        {isRecordZoom && activeClip && (
          <DynamicZoomOverlay key={`${activeClip.id}:${previewSource.path}:${activeClip.in}:${activeClip.out}`}
            clip={activeClip} source={previewSource} videoRef={videoRef} onView={setLiveCamera} />
        )}
        {!isOverlayMode && <TransportBar videoRef={videoRef} playbackClip={activeClip} onTogglePlay={togglePlay}
          presentationClip={isPlaybackMode && !skillMarking ? originalClip : null}
          playingReplay={playingReplay} onSeekPresentation={seekPresentation} />}
      </div>
    </div>
  );
}
