import type { Clip } from '../../shared/types';

const fmt = (n: number) => String(Number(n.toFixed(8)));

/** Map source timestamps through the same sampled clock used by preview. */
export function playbackSetpts(clip: Clip): string {
  const points = clip.timeMap;
  if (!points || points.length < 2) return clip.speed === 1 ? 'PTS-STARTPTS' : `(PTS-STARTPTS)/${fmt(clip.speed)}`;
  const t = '((PTS-STARTPTS)*TB)';
  let expression = '0';
  for (let i = points.length - 2; i >= 0; i--) {
    const a = points[i]!, b = points[i + 1]!;
    const segment = `(${fmt(a.output)}+(${t}-${fmt(a.t)})*${fmt((b.output - a.output) / (b.t - a.t))})`;
    expression = i === points.length - 2 ? segment : `if(lt(${t}\\,${fmt(b.t)})\\,${segment}\\,${expression})`;
  }
  return `'(${expression})/TB'`;
}
