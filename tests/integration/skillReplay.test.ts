import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { exportClip, exportSequence } from '../../src/main/ffmpeg/exporter';
import { probeVideo } from '../../src/main/ffmpeg/probe';
import type { Clip, ExportFormat } from '../../src/shared/types';
import { presentationDuration } from '../../src/shared/skillReplay';
import { execFileSync } from 'child_process';
const ffmpeg = require('ffmpeg-static') as string;

jest.setTimeout(180000);
const source = { id: 's1', path: path.resolve(__dirname, '../fixtures/test-pattern.mp4'), duration: 5, width: 320, height: 240, fps: 30 };
const clip: Clip = { id: 'c1', name: 'Skill', in: 0, out: 4, speed: 1,
  zoom: { x: 0, y: 0, width: 320, height: 240 }, focusMarkers: [],
  skillMoment: { enabled: true, time: 2, cx: 200, cy: 120 } };

test.each(['standard', 'instagram'] as ExportFormat[])('skill replay is included in %s clip exports and can be disabled', async format => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rm-skill-'));
  try {
    const outputPath = path.join(dir, 'skill.mp4');
    expect(await exportClip({ runId: `skill-${format}`, clip, source, outputPath, format })).toMatchObject({ ok: true });
    const meta = await probeVideo(outputPath);
    expect(meta.duration).toBeGreaterThan(8.5);
    expect(Math.abs(meta.duration - presentationDuration(clip))).toBeLessThan(0.1);
    expect(meta.width).toBe(format === 'instagram' ? 1080 : 320);
    const off = { ...clip, skillMoment: { ...clip.skillMoment!, enabled: false } };
    expect(await exportClip({ runId: `off-${format}`, clip: off, source, outputPath, format })).toMatchObject({ ok: true });
    expect((await probeVideo(outputPath)).duration).toBeLessThan(4.2);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('sequence exports append the replay before the following clip and span the full music track', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rm-skill-seq-'));
  try {
    const next: Clip = { ...clip, id: 'c2', in: 0, out: 1, skillMoment: undefined };
    const outputPath = path.join(dir, 'sequence.mp4');
    expect(await exportSequence({ runId: 'skill-seq', clips: [clip, next], sources: [source],
      sequence: [{ clipId: 'c1' }, { clipId: 'c2' }], outputPath,
      sequenceBackingTrack: { path: source.path, volume: 0.4, muteSource: true },
    })).toMatchObject({ ok: true });
    const meta = await probeVideo(outputPath);
    expect(meta.duration).toBeGreaterThan(9.5);
    expect(Math.abs(meta.duration - presentationDuration(clip) - 1)).toBeLessThan(0.1);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test.each((['standard', 'instagram'] as ExportFormat[]).flatMap(format => [false, true].map(manual => ({ format, manual }))))(
  'the $format replay includes the action with custom Reel framing: $manual', async ({ format, manual }) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rm-skill-pixels-'));
  try {
    const input = path.join(dir, 'target.mp4');
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i',
      'color=c=black:s=320x240:r=30:d=5,drawbox=x=234:y=114:w=12:h=12:color=white:t=fill',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', input]);
    const outputPath = path.join(dir, 'replay.mp4');
    const marked = { ...clip, skillMoment: { enabled: true, time: 2, cx: 240, cy: 120 },
      ...(manual ? { reelFraming: { panPath: [{ t: 0, cx: 200 }, { t: 4, cx: 200 }],
        replayIn: 0.6, replayPanPath: [{ t: 0, cx: 120 }, { t: 2.6, cx: 120 }] } } : {}) };
    expect(await exportClip({ runId: `skill-pixels-${format}`, clip: marked, source: { ...source, path: input }, outputPath, format })).toMatchObject({ ok: true });
    const pixels = execFileSync(ffmpeg, ['-v', 'error', '-ss', '6.8', '-i', outputPath,
      '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { maxBuffer: 8 * 1024 * 1024 });
    const width = format === 'instagram' ? 1080 : 320;
    const y = format === 'instagram' ? 960 : 120;
    const actionX = manual && format === 'instagram' ? 720 : width / 2;
    expect(pixels[(y * width + actionX) * 3]).toBeGreaterThan(200);
    expect(pixels[(y * width + width * 0.75) * 3]).toBeLessThan(30);
    if (manual && format === 'instagram') expect(pixels[(y * width + width / 2) * 3]).toBeLessThan(30);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
