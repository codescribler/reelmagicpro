import type { Clip, ReelPanPoint } from '../../shared/types';

/** The same source frame can occur twice in one complete clip. */
export class ReelFramingCapture {
  readonly main: ReelPanPoint[] = [];
  readonly replay: ReelPanPoint[] = [];

  append(replaying: boolean, clip: Pick<Clip, 'in' | 'out'>, time: number, cx: number): boolean {
    if (![time, cx].every(Number.isFinite)) return false;
    const points = replaying ? this.replay : this.main;
    const t = Math.max(0, Math.min(clip.out - clip.in, time - clip.in));
    if (points.length && t - points[points.length - 1]!.t < 0.001) return false;
    points.push({ t, cx });
    return true;
  }
}
