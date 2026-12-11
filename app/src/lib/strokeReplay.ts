import type { DoodleColor } from './stepD';

export type ReplayPoint = [number, number] | [number, number, number];
export type ReplayStroke = { color: DoodleColor; width: number; points: ReplayPoint[] };
export type ReplayFrame = { strokeIndex: number; pointCount: number; atMs: number };

const POINT_INTERVAL_MS = 16;
const MAX_STROKE_GAP_MS = 600;
const MAX_REPLAY_MS = 8_000;

export function strokeReplaySchedule(strokes: ReplayStroke[]): ReplayFrame[] {
  const raw: ReplayFrame[] = [];
  let previousAt = 0;

  strokes.forEach((stroke, strokeIndex) => {
    stroke.points.forEach((point, pointIndex) => {
      const timestamp = point.length === 3 ? point[2] : undefined;
      const candidate = typeof timestamp === 'number' && Number.isFinite(timestamp)
        ? Math.max(0, timestamp)
        : previousAt + POINT_INTERVAL_MS;
      let atMs: number;
      if (raw.length === 0) {
        atMs = candidate;
      } else if (pointIndex === 0) {
        const gap = Math.max(POINT_INTERVAL_MS, candidate - previousAt);
        atMs = previousAt + Math.min(gap, MAX_STROKE_GAP_MS);
      } else {
        atMs = Math.max(previousAt + 1, candidate);
      }
      raw.push({ strokeIndex, pointCount: pointIndex + 1, atMs });
      previousAt = atMs;
    });
  });

  if (raw.length === 0) return [];
  const firstAt = raw[0].atMs;
  const duration = raw[raw.length - 1].atMs - firstAt;
  const scale = duration > MAX_REPLAY_MS ? MAX_REPLAY_MS / duration : 1;
  return raw.map((frame) => ({
    ...frame,
    atMs: Math.round((frame.atMs - firstAt) * scale),
  }));
}
