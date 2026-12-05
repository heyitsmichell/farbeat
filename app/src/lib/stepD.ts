// Pure logic for step D: morning voice + doodles. Limits mirror docs/CONTRACTS.md (queue_morning_voice, send_doodle).
import { placeFromTz } from './place';
import { formatClockAt } from './clockFormat';

// ---- voice
export const VOICE_MIN_MS = 500;
export const VOICE_MAX_MS = 30_000;
export const clampVoiceMs = (ms: number): number => (Number.isFinite(ms) ? Math.min(VOICE_MAX_MS, Math.max(0, Math.round(ms))) : 0);
export const voiceLongEnough = (ms: number): boolean => ms >= VOICE_MIN_MS;
/** 14000 -> "0:14" */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** "Plays at 7:30 am Lisbon · in 6 h" (recipient's local clock; countdown from `now`). */
export function deliverLabel(deliverAfter: string | Date, now: Date, recipientTz: string, use24 = false): string {
  const at = typeof deliverAfter === 'string' ? new Date(deliverAfter) : deliverAfter;
  const time = formatClockAt(at, recipientTz, use24);
  const ms = at.getTime() - now.getTime();
  const where = placeFromTz(recipientTz);
  const head = where ? `Plays at ${time} ${where}` : `Plays at ${time}`;
  if (ms <= 60_000) return `${head} · now`;
  const mins = Math.round(ms / 60_000);
  const rel = mins < 60 ? `${mins} min` : `${Math.round(mins / 60)} h`;
  return `${head} · in ${rel}`;
}

/** R15-48: "Mika hears it at 7:30 am" (+ " Lisbon" with place) for a queued voice; "Mika can hear it now" once due. */
export function hearsAtLine(name: string, deliverAfter: string | Date, now: Date, recipientTz: string, use24 = false, withPlace = false): string {
  const at = typeof deliverAfter === 'string' ? new Date(deliverAfter) : deliverAfter;
  if (at.getTime() - now.getTime() <= 60_000) return `${name} can hear it now`;
  const where = withPlace ? placeFromTz(recipientTz) : null;
  return `${name} hears it at ${formatClockAt(at, recipientTz, use24)}${where ? ` ${where}` : ''}`;
}

// ---- doodle
export const DOODLE_COLORS = ['rose', 'blush', 'lavender', 'sky', 'butter', 'mint'] as const; // server names; UI "cocoa" is `blush`
export type DoodleColor = (typeof DOODLE_COLORS)[number];
export const DOODLE_HEX: Record<DoodleColor, string> = { rose: '#C2456A', blush: '#3B2A2F', lavender: '#8F7CC9', sky: '#5C8FC2', butter: '#E3B23C', mint: '#4E9A7A' };
export const DOODLE_LABEL: Record<DoodleColor, string> = { rose: 'Rose', blush: 'Cocoa', lavender: 'Lavender', sky: 'Sky', butter: 'Butter', mint: 'Mint' };
export const DOODLE_WIDTHS = [4, 8, 14] as const;
export const MAX_STROKES = 200;
export const MAX_POINTS = 500;
export const MAX_SVG_BYTES = 600_000;
export const CAPTION_MAX = 80;
export type Pt = [number, number];
export type Stroke = { color: DoodleColor; width: number; points: Pt[] };
export type DoodleSvg = { strokes: Stroke[]; fills: never[] };

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const round3 = (n: number) => Math.round(n * 1000) / 1000;
/** Screen px -> 0..1 within the canvas, rounded to 3 decimals. */
export function normalizePoint(x: number, y: number, w: number, h: number): Pt {
  return [round3(clamp01(w > 0 ? x / w : 0)), round3(clamp01(h > 0 ? y / h : 0))];
}
/** Drop points closer than `minDist` to the previous kept one, then evenly thin to `max`; always keeps first and last. */
export function decimate(points: Pt[], max = MAX_POINTS, minDist = 0.004): Pt[] {
  if (points.length <= 1) return points.slice();
  const kept: Pt[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const p = kept[kept.length - 1];
    if (Math.hypot(points[i][0] - p[0], points[i][1] - p[1]) >= minDist) kept.push(points[i]);
  }
  kept.push(points[points.length - 1]);
  if (kept.length <= max) return kept;
  const out: Pt[] = [];
  for (let i = 0; i < max; i++) out.push(kept[Math.round((i * (kept.length - 1)) / (max - 1))]);
  return out;
}
/** A single tap becomes a two-point dot so the server's >=1 point rule and renderers both work. */
export function finishStroke(color: DoodleColor, width: number, points: Pt[]): Stroke | null {
  if (points.length === 0) return null;
  const pts = decimate(points);
  return { color, width: Math.min(24, Math.max(2, Math.round(width))), points: pts.length === 1 ? [pts[0], [pts[0][0], pts[0][1]]] : pts };
}
/** Eraser: ids of strokes with a point within `radius` (0..1 units) of (x, y), or a segment passing that close. */
export function strokesHit(strokes: Stroke[], x: number, y: number, radius = 0.04): number[] {
  const hit: number[] = [];
  strokes.forEach((s, i) => {
    for (let k = 0; k < s.points.length; k++) {
      const [ax, ay] = s.points[k];
      if (Math.hypot(ax - x, ay - y) <= radius) { hit.push(i); return; }
      if (k > 0) {
        const [bx, by] = s.points[k - 1];
        const dx = ax - bx; const dy = ay - by; const l2 = dx * dx + dy * dy;
        const t = l2 === 0 ? 0 : clamp01(((x - bx) * dx + (y - by) * dy) / l2);
        if (Math.hypot(bx + t * dx - x, by + t * dy - y) <= radius) { hit.push(i); return; }
      }
    }
  });
  return hit;
}
export const buildDoodleSvg = (strokes: Stroke[]): DoodleSvg => ({ strokes, fills: [] });
export const svgBytes = (svg: unknown): number => JSON.stringify(svg).length;
/** Same rules as the server's INVALID_SVG; returns null when valid. */
export function validateDoodle(svg: DoodleSvg): string | null {
  if (svg.strokes.length === 0) return 'EMPTY';
  if (svg.strokes.length > MAX_STROKES) return 'TOO_MANY_STROKES';
  for (const s of svg.strokes) {
    if (!DOODLE_COLORS.includes(s.color)) return 'BAD_COLOR';
    if (s.width < 2 || s.width > 24) return 'BAD_WIDTH';
    if (s.points.length < 1 || s.points.length > MAX_POINTS) return 'BAD_POINTS';
    for (const [x, y] of s.points) if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return 'BAD_COORD';
  }
  return svgBytes(svg) > MAX_SVG_BYTES ? 'TOO_BIG' : null;
}
/** Server-side doodle jsonb -> strokes (defensive: drops anything malformed). */
export function parseDoodleStrokes(svg: unknown): Stroke[] {
  const raw = (svg as { strokes?: unknown } | null)?.strokes;
  if (!Array.isArray(raw)) return [];
  const out: Stroke[] = [];
  for (const s of raw.slice(0, MAX_STROKES)) {
    const o = s as { color?: unknown; width?: unknown; points?: unknown };
    if (!DOODLE_COLORS.includes(o.color as DoodleColor) || typeof o.width !== 'number' || !Array.isArray(o.points)) continue;
    const pts = (o.points as unknown[]).filter((p): p is Pt => Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number').slice(0, MAX_POINTS);
    if (pts.length) out.push({ color: o.color as DoodleColor, width: o.width, points: pts });
  }
  return out;
}
/** SVG path data for a stroke in a `size`-square box. */
export function strokePath(s: Stroke, size: number): string {
  return s.points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${(x * size).toFixed(1)} ${(y * size).toFixed(1)}`).join(' ');
}

/** Preview before a voice is queued: the next 7:30 am in the partner zone (the server uses their real sleep_end). */
export function nextWake(now: Date, tz: string): Date {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  let delta = 7 * 60 + 30 - (h * 60 + m);
  if (delta <= 0) delta += 24 * 60;
  return new Date(now.getTime() + delta * 60_000);
}
