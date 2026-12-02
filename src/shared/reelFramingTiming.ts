import type { ReelFraming, ReelPanPoint } from './types';

/** Keep recorded replay framing on the same source frames after a trim. */
export function replayReelPath(framing: ReelFraming | undefined, start: number, duration: number): ReelPanPoint[] | null {
  const path = framing?.replayPanPath;
  if (!path?.length) return null;
  const offset = start - (framing!.replayIn ?? start);
  function at(time: number): number {
    if (time <= path![0]!.t) return path![0]!.cx;
    const last = path![path!.length - 1]!;
    if (time >= last.t) return last.cx;
    const i = path!.findIndex(p => p.t > time);
    const a = path![i - 1]!, b = path![i]!;
    return a.cx + (b.cx - a.cx) * (time - a.t) / (b.t - a.t);
  }
  return [{ t: 0, cx: at(offset) },
    ...path.filter(p => p.t > offset + 1e-6 && p.t < offset + duration - 1e-6).map(p => ({ ...p, t: p.t - offset })),
    { t: duration, cx: at(offset + duration) }];
}
