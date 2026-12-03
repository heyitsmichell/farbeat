// Draw together (Phase 1, Pro): pure state for a shared live canvas. Each person owns their strokes; messages from
// the partner can only add or remove the partner's own strokes. Points are normalized 0..1 (stepD), so screen sizes differ freely.
import { DOODLE_COLORS, DOODLE_WIDTHS, MAX_POINTS, MAX_STROKES, decimate, type DoodleColor, type Pt, type Stroke } from './stepD';

export type LiveStroke = Stroke & { id: string; by: string };
export type RoomState = { strokes: LiveStroke[]; live: Record<string, LiveStroke | undefined> };
export type DrawMsg =
  | { t: 'pts'; id: string; by: string; color: DoodleColor; width: number; pts: Pt[] }
  | { t: 'end'; id: string; by: string; color: DoodleColor; width: number; pts: Pt[] }
  | { t: 'erase'; by: string; ids: string[] }
  | { t: 'clear'; by: string }
  | { t: 'state'; by: string; strokes: LiveStroke[] }
  | { t: 'hello'; by: string };

export const EMPTY_ROOM: RoomState = { strokes: [], live: {} };
/** Per-person cap so two people together still fit one doodle (MAX_STROKES). */
export const MAX_STROKES_EACH = Math.floor(MAX_STROKES / 2);

const isId = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 64;
const okPt = (p: unknown): p is Pt => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && n >= 0 && n <= 1);
const okPts = (v: unknown, max = MAX_POINTS): v is Pt[] => Array.isArray(v) && v.length <= max && v.every(okPt);
const okColor = (v: unknown): v is DoodleColor => typeof v === 'string' && (DOODLE_COLORS as readonly string[]).includes(v);
const okWidth = (v: unknown): v is number => typeof v === 'number' && (DOODLE_WIDTHS as readonly number[]).includes(v);

/** Validates an incoming broadcast payload. Anything malformed is dropped. */
export function parseDrawMsg(v: unknown): DrawMsg | null {
  if (!v || typeof v !== 'object') return null;
  const m = v as Record<string, unknown>;
  if (!isId(m.by)) return null;
  switch (m.t) {
    case 'pts': case 'end':
      return isId(m.id) && okColor(m.color) && okWidth(m.width) && okPts(m.pts) ? (m as DrawMsg) : null;
    case 'erase':
      return Array.isArray(m.ids) && m.ids.length <= MAX_STROKES && m.ids.every(isId) ? (m as DrawMsg) : null;
    case 'clear': case 'hello':
      return m as DrawMsg;
    case 'state':
      return Array.isArray(m.strokes) && m.strokes.length <= MAX_STROKES_EACH
        && m.strokes.every((s) => s && typeof s === 'object' && isId((s as LiveStroke).id) && (s as LiveStroke).by === m.by
          && okColor((s as LiveStroke).color) && okWidth((s as LiveStroke).width) && okPts((s as LiveStroke).points) && (s as LiveStroke).points.length > 0)
        ? (m as DrawMsg) : null;
    default: return null;
  }
}

export const mine = (s: RoomState, me: string) => s.strokes.filter((x) => x.by === me);

/** Applies one message. `self` is true for messages this phone produced (same reducer, so both phones agree). */
export function applyDraw(s: RoomState, m: DrawMsg): RoomState {
  switch (m.t) {
    case 'pts': {
      const cur = s.live[m.by];
      const pts = cur && cur.id === m.id ? [...cur.points, ...m.pts].slice(-MAX_POINTS * 4) : m.pts.slice();
      return { ...s, live: { ...s.live, [m.by]: { id: m.id, by: m.by, color: m.color, width: m.width, points: pts } } };
    }
    case 'end': {
      const live = { ...s.live }; delete live[m.by];
      if (!m.pts.length || s.strokes.some((x) => x.id === m.id)) return { ...s, live };
      if (mine(s, m.by).length >= MAX_STROKES_EACH) return { ...s, live };
      const stroke: LiveStroke = { id: m.id, by: m.by, color: m.color, width: m.width, points: decimate(m.pts) };
      return { strokes: [...s.strokes, stroke], live };
    }
    case 'erase': {
      const ids = new Set(m.ids);
      return { ...s, strokes: s.strokes.filter((x) => !(x.by === m.by && ids.has(x.id))) };
    }
    case 'clear': {
      const live = { ...s.live }; delete live[m.by];
      return { strokes: s.strokes.filter((x) => x.by !== m.by), live };
    }
    case 'state': {
      const others = s.strokes.filter((x) => x.by !== m.by);
      return { ...s, strokes: [...others, ...m.strokes.slice(0, MAX_STROKES_EACH).map((x) => ({ ...x, points: decimate(x.points) }))] };
    }
    default: return s;
  }
}

/** Everything to paint: committed strokes, then strokes still being drawn. */
export const paintable = (s: RoomState): Stroke[] => [...s.strokes, ...Object.values(s.live).filter((x): x is LiveStroke => !!x && x.points.length > 0)];

/** Where the partner's pen is right now (last point of their stroke in progress), or null. */
export function partnerPen(s: RoomState, me: string): Pt | null {
  for (const [by, st] of Object.entries(s.live)) if (by !== me && st && st.points.length) return st.points[st.points.length - 1];
  return null;
}

/** Plain strokes for send_doodle (both people's lines, oldest first). */
export const toDoodleStrokes = (s: RoomState): Stroke[] => s.strokes.map(({ color, width, points }) => ({ color, width, points }));
