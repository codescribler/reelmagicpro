import { useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Clip, SourceMeta } from '../../shared/types';
import { makeSkillReplay, presentationDuration, presentationElapsed, presentationSourceAt } from '../../shared/skillReplay';
import { clipPlaybackRate } from '../../shared/playbackTiming';
import { PlaybackIntent } from '../state/playbackIntent';

/** One video element, one continuous clip timeline, including its optional replay. */
export function useClipPresentation(clip: Clip, source: SourceMeta, videoRef: RefObject<HTMLVideoElement>) {
  const replay = useMemo(() => makeSkillReplay(clip, source), [clip, source]);
  const [playingReplay, setPlayingReplay] = useState(false);
  const [ready, setReady] = useState(false);
  const [time, setTime] = useState(0);
  const phase = useRef(false);
  const intent = useRef(new PlaybackIntent());
  const latest = useRef({ clip, replay });
  latest.current = { clip, replay };
  const duration = presentationDuration(clip);

  function seek(elapsed: number, play?: boolean) {
    const v = videoRef.current;
    if (!v) return;
    const target = presentationSourceAt(clip, Math.max(0, Math.min(duration, elapsed)));
    phase.current = target.replay;
    setPlayingReplay(target.replay);
    const active = target.replay && replay ? replay : clip;
    v.currentTime = Math.max(active.in, Math.min(active.out, target.time));
    v.playbackRate = clipPlaybackRate(active, v.currentTime - active.in);
    setTime(presentationElapsed(clip, v.currentTime, target.replay));
    if (play) v.play().catch(() => {});
    else if (v.paused) intent.current.stop();
  }

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const reset = () => {
      v.pause();
      intent.current.stop();
      phase.current = false;
      setPlayingReplay(false);
      v.currentTime = clip.in;
      v.muted = true;
      setTime(0);
      setReady(v.readyState >= 2);
    };
    setReady(false);
    if (v.readyState >= 1) reset();
    v.addEventListener('loadeddata', reset);
    return () => v.removeEventListener('loadeddata', reset);
  }, [clip, source.path]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onPlay = () => intent.current.onPlay(v.paused);
    const onPause = () => intent.current.onPause(v.ended);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    let frame = 0;
    const tick = () => {
      const v = videoRef.current;
      const { clip: main, replay: tail } = latest.current;
      if (v && v.readyState >= 2 && !v.seeking) {
        let active = phase.current && tail ? tail : main;
        if (intent.current.canAdvance(v) && v.currentTime >= active.out) {
          if (!phase.current && tail) {
            phase.current = true;
            setPlayingReplay(true);
            active = tail;
            v.currentTime = tail.in;
            v.play().catch(() => {});
          } else {
            intent.current.stop();
            v.pause();
            if (v.currentTime > active.out + 0.001) v.currentTime = active.out;
          }
        }
        v.playbackRate = clipPlaybackRate(active, v.currentTime - active.in);
        setTime(presentationElapsed(main, v.currentTime, phase.current));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, []);

  return { activeClip: playingReplay && replay ? replay : clip, playingReplay, ready, time, duration,
    play: () => seek(0, true), pause: () => { intent.current.stop(); videoRef.current?.pause(); }, seek };
}
