import type { Clip } from './types';

type Clock = Pick<Clip, 'speed' | 'timeMap'>;
type TimePoint = { t: number; output: number };

function interval(points: TimePoint[], time: number, inverse = false) {
  const field = inverse ? 'output' : 't';
  let i = 1;
  while (i < points.length - 1 && points[i]![field] < time) i++;
  return [points[i - 1]!, points[i]!] as const;
}

export function clipOutputTime(clock: Clock, sourceTime: number): number {
  if (!clock.timeMap || clock.timeMap.length < 2) return sourceTime / clock.speed;
  const [a, b] = interval(clock.timeMap, sourceTime);
  return a.output + (sourceTime - a.t) * (b.output - a.output) / (b.t - a.t);
}

export function clipSourceTime(clock: Clock, outputTime: number): number {
  if (!clock.timeMap || clock.timeMap.length < 2) return outputTime * clock.speed;
  const [a, b] = interval(clock.timeMap, outputTime, true);
  return a.t + (outputTime - a.output) * (b.t - a.t) / (b.output - a.output);
}

export function clipPlaybackRate(clock: Clock, sourceTime: number): number {
  if (!clock.timeMap || clock.timeMap.length < 2) return clock.speed;
  const [a, b] = interval(clock.timeMap, sourceTime);
  return (b.t - a.t) / (b.output - a.output);
}

export function clipPlaybackDuration(clip: Pick<Clip, 'in' | 'out' | 'speed' | 'timeMap'>) {
  return clipOutputTime(clip, clip.out - clip.in);
}

export function rampedTimeMap(duration: number, from: number, to: number, ramp: number): TimePoint[] | undefined {
  if (ramp <= 0 || from === to) return undefined;
  const times = [...new Set([0, ramp, ...Array.from({ length: 32 }, (_, i) => duration * (i + 1) / 32)])]
    .sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1]! > 1e-8);
  const points = [{ t: 0, output: 0 }];
  for (const t of times.slice(1)) {
    const previous = points[points.length - 1]!;
    const x = Math.max(0, Math.min(1, (previous.t + t) / (2 * ramp)));
    const rate = from + (to - from) * x * x * (3 - 2 * x);
    points.push({ t, output: previous.output + (t - previous.t) / rate });
  }
  return points;
}
