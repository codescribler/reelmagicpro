import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Clip, SourceMeta } from '../../shared/types';
import { makeSkillReplay } from '../../shared/skillReplay';
import { useProjectStore } from '../state/projectStore';
import { SkillReplaySession } from '../state/skillReplaySession';

export function useSkillReplay(clip: Clip | null, source: SourceMeta | null, key: string, allowed: boolean) {
  const request = useProjectStore(s => s.skillReplayRequest);
  const consumed = useRef<typeof request>(null);
  const session = useRef(new SkillReplaySession());
  const [, refresh] = useState(0);
  const replay = useMemo(() => clip && source ? makeSkillReplay(clip, source) : null, [clip, source]);
  const inReplay = session.current.enter(key, allowed && !!replay);
  const playingReplay = !!replay && inReplay;
  const previous = useRef({ clipId: clip?.id, playingReplay });
  useEffect(() => {
    if (previous.current.clipId === clip?.id && previous.current.playingReplay && !replay) {
      useProjectStore.getState().requestPause();
    }
    previous.current = { clipId: clip?.id, playingReplay };
  }, [clip?.id, playingReplay, replay]);
  const selectReplay = useCallback((selected: boolean) => {
    if (!allowed) return;
    if (selected && replay) session.current.start(key);
    else session.current.enter(key, false);
    refresh(v => v + 1);
  }, [allowed, replay, key]);
  const startReplay = useCallback(() => selectReplay(true), [selectReplay]);
  useEffect(() => {
    if (!request || request === consumed.current || request.clipId !== clip?.id || !allowed || !replay) return;
    consumed.current = request;
    session.current.start(key);
    refresh(v => v + 1);
  }, [request, clip?.id, allowed, replay, key]);
  return { activeClip: playingReplay ? replay : clip, playingReplay, replay, startReplay, selectReplay };
}
