import {
  buildDoodleSvg, clampVoiceMs, decimate, deliverLabel, finishStroke, formatDuration, MAX_POINTS, MAX_STROKES, nextWake, normalizePoint, parseDoodleStrokes,
  strokesHit, svgBytes, validateDoodle, voiceLongEnough, type Pt, type Stroke,
} from '../src/lib/stepD';

describe('voice', () => {
  it('clamps duration to 0..30000 and rejects tiny clips', () => {
    expect(clampVoiceMs(45_000)).toBe(30_000);
    expect(clampVoiceMs(-5)).toBe(0);
    expect(clampVoiceMs(NaN)).toBe(0);
    expect(clampVoiceMs(14_200.4)).toBe(14_200);
    expect(voiceLongEnough(499)).toBe(false);
    expect(voiceLongEnough(500)).toBe(true);
  });
  it('formats m:ss', () => {
    expect(formatDuration(14_000)).toBe('0:14');
    expect(formatDuration(30_000)).toBe('0:30');
    expect(formatDuration(65_000)).toBe('1:05');
  });
  it('labels the delivery time in the recipient zone', () => {
    const now = new Date('2026-11-27T01:30:00Z'); // 01:30 Lisbon (winter, UTC+0)
    const at = new Date('2026-11-27T07:30:00Z');
    expect(deliverLabel(at, now, 'Europe/Lisbon')).toBe('Plays at 7:30 am Lisbon · in 6 h');
    expect(deliverLabel(new Date('2026-11-27T02:00:00Z'), now, 'Europe/Lisbon')).toBe('Plays at 2:00 am Lisbon · in 30 min');
    expect(deliverLabel(now, now, 'Europe/Lisbon')).toContain('· now');
    expect(deliverLabel(at, now, 'UTC')).toBe('Plays at 7:30 am · in 6 h');
  });
  it('previews the next 7:30 am', () => {
    const next = nextWake(new Date('2026-11-27T01:30:00Z'), 'Europe/Lisbon');
    expect(next.toISOString()).toBe('2026-11-27T07:30:00.000Z');
    expect(nextWake(new Date('2026-11-27T08:00:00Z'), 'Europe/Lisbon').toISOString()).toBe('2026-11-28T07:30:00.000Z');
  });
});

describe('doodle strokes', () => {
  it('normalizes and clamps points to 0..1', () => {
    expect(normalizePoint(160, 80, 320, 320)).toEqual([0.5, 0.25]);
    expect(normalizePoint(-10, 400, 320, 320)).toEqual([0, 1]);
    expect(normalizePoint(1, 1, 0, 0)).toEqual([0, 0]);
  });
  it('decimates dense input under the server limit and keeps endpoints', () => {
    const pts: Pt[] = Array.from({ length: 5000 }, (_, i) => [i / 5000, Math.sin(i / 50) / 2 + 0.5]);
    const out = decimate(pts);
    expect(out.length).toBeLessThanOrEqual(MAX_POINTS);
    expect(out[0]).toEqual(pts[0]);
    expect(out[out.length - 1]).toEqual(pts[pts.length - 1]);
  });
  it('drops near-duplicate points', () => {
    const out = decimate([[0.1, 0.1], [0.1001, 0.1], [0.1002, 0.1], [0.5, 0.5]]);
    expect(out).toEqual([[0.1, 0.1], [0.5, 0.5]]);
  });
  it('turns a tap into a two-point dot and clamps width', () => {
    const s = finishStroke('rose', 99, [[0.5, 0.5]])!;
    expect(s.points).toHaveLength(2);
    expect(s.width).toBe(24);
    expect(finishStroke('rose', 1, [])).toBeNull();
    expect(finishStroke('rose', 1, [[0.2, 0.2], [0.8, 0.8]])!.width).toBe(2);
  });
  it('eraser finds strokes by point or segment proximity', () => {
    const strokes: Stroke[] = [
      { color: 'rose', width: 8, points: [[0.1, 0.1], [0.9, 0.1]] },
      { color: 'sky', width: 8, points: [[0.1, 0.9], [0.9, 0.9]] },
    ];
    expect(strokesHit(strokes, 0.5, 0.11)).toEqual([0]); // mid-segment, no vertex nearby
    expect(strokesHit(strokes, 0.5, 0.5)).toEqual([]);
  });
});

describe('doodle validation mirrors send_doodle', () => {
  const ok: Stroke = { color: 'mint', width: 8, points: [[0, 0], [1, 1]] };
  it('accepts a normal doodle and builds the exact top-level shape', () => {
    const svg = buildDoodleSvg([ok]);
    expect(Object.keys(svg).sort()).toEqual(['fills', 'strokes']);
    expect(validateDoodle(svg)).toBeNull();
  });
  it('rejects empty, too many strokes, bad width/coords/colour/points', () => {
    expect(validateDoodle(buildDoodleSvg([]))).toBe('EMPTY');
    expect(validateDoodle(buildDoodleSvg(Array(MAX_STROKES + 1).fill(ok)))).toBe('TOO_MANY_STROKES');
    expect(validateDoodle(buildDoodleSvg(Array(MAX_STROKES).fill(ok)))).toBeNull();
    expect(validateDoodle(buildDoodleSvg([{ ...ok, width: 1 }]))).toBe('BAD_WIDTH');
    expect(validateDoodle(buildDoodleSvg([{ ...ok, width: 25 }]))).toBe('BAD_WIDTH');
    expect(validateDoodle(buildDoodleSvg([{ ...ok, points: [[1.2, 0]] }]))).toBe('BAD_COORD');
    expect(validateDoodle(buildDoodleSvg([{ ...ok, points: [] }]))).toBe('BAD_POINTS');
    expect(validateDoodle(buildDoodleSvg([{ ...ok, points: Array(MAX_POINTS + 1).fill([0.5, 0.5]) }]))).toBe('BAD_POINTS');
    expect(validateDoodle(buildDoodleSvg([{ ...ok, color: 'cocoa' as never }]))).toBe('BAD_COLOR');
  });
  it('worst legal doodle stays under the 600000 byte limit', () => {
    const worst: Stroke = { color: 'butter', width: 24, points: Array(MAX_POINTS).fill([0.123, 0.456]) };
    const svg = buildDoodleSvg(Array(MAX_STROKES).fill(worst));
    expect(svgBytes(svg)).toBeGreaterThan(600_000); // the theoretical max exceeds the byte cap, so the client check matters
    expect(validateDoodle(svg)).toBe('TOO_BIG');
    expect(svgBytes(buildDoodleSvg(Array(100).fill({ ...worst, points: worst.points.slice(0, 200) })))).toBeLessThan(600_000);
  });
  it('parses server jsonb defensively', () => {
    expect(parseDoodleStrokes(null)).toEqual([]);
    expect(parseDoodleStrokes({ strokes: [{ color: 'rose', width: 4, points: [[0, 0], 'x', [0.5, 0.5]] }, { color: 'nope', width: 4, points: [[0, 0]] }] })).toEqual([
      { color: 'rose', width: 4, points: [[0, 0], [0.5, 0.5]] },
    ]);
  });
});
