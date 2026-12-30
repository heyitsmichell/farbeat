// Drawing "Our world": Mercator, how far to zoom, where pins and labels go, and the land as one SVG path. Pure.
import type { Home, Pin } from './mapLogic';

export interface XY { x: number; y: number }
export interface Size { width: number; height: number }
/** Screen = (map - centre) * scale + half the size. Map units are degrees of longitude. */
export interface View { cx: number; cy: number; scale: number; size: Size }

export const MAX_SCALE = 60; // px a degree: about one city region on a phone
const PAD = 44;
/** Pins closer than this become one: 44 pt targets may touch, not cover each other. */
export const TOUCH = 40;
const HOMES_APART = 52;

export const mercY = (lat: number): number => {
  const l = Math.max(-84, Math.min(84, lat));
  return (Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360)) * 180) / Math.PI;
};
/** The same longitude, at most half a turn from `near`. */
export const unwrap = (lon: number, near: number): number => {
  const d = (((lon - near) % 360) + 540) % 360 - 180;
  return near + d;
};
/** Halfway between two longitudes, the short way round. */
export const midLon = (a: number, b: number): number => (a + unwrap(b, a)) / 2;

/** Opposite the widest empty stretch: Fiji and Hawaii belong together, across the date line. */
function middleOf(lons: number[]): number {
  if (!lons.length) return 10;
  const s = lons.map((l) => ((l % 360) + 360) % 360).sort((a, b) => a - b);
  let gap = -1;
  let start = 0;
  s.forEach((l, i) => {
    const d = i + 1 < s.length ? s[i + 1] - l : s[0] + 360 - l;
    if (d > gap) [gap, start] = [d, l + d];
  });
  const mid = start + (360 - gap) / 2;
  return unwrap(mid, 0);
}

export function fitView(points: { lat: number; lon: number }[], homes: { lat: number; lon: number }[], size: Size): View {
  const world = size.width / 360;
  if (!points.length && !homes.length) return { cx: 10, cy: 25, scale: world, size };
  const near = homes.length === 2 ? midLon(homes[0].lon, homes[1].lon) : middleOf([...points, ...homes].map((p) => p.lon));
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of [...points, ...homes]) { xs.push(unwrap(p.lon, near)); ys.push(mercY(p.lat)); }
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // one city alone still shows the countries around it
  const spanX = Math.max(x1 - x0, 14);
  const spanY = Math.max(y1 - y0, 14);
  const pad = Math.min(PAD, size.width / 4, size.height / 4);
  const scale = Math.max(world * 0.8, Math.min(MAX_SCALE, (size.width - 2 * pad) / spanX, (size.height - 2 * pad) / spanY));
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale, size };
}
export function toScreen(v: View, p: { lat: number; lon: number }): XY {
  return { x: (unwrap(p.lon, v.cx) - v.cx) * v.scale + v.size.width / 2, y: (v.cy - mercY(p.lat)) * v.scale + v.size.height / 2 };
}

// ---------------------------------------------------------------- land
/** Google's polyline text with two decimals: lon, lat pairs, flat. */
export function decodeRing(s: string): number[] {
  const out: number[] = [];
  let i = 0;
  const last = [0, 0];
  while (i < s.length) {
    let shift = 0;
    let v = 0;
    let b: number;
    do { b = s.charCodeAt(i++) - 63; v |= (b & 31) << shift; shift += 5; } while (b >= 32 && i < s.length);
    const axis = out.length & 1;
    last[axis] += v & 1 ? ~(v >> 1) : v >> 1;
    out.push(last[axis] / 100);
  }
  return out;
}
export interface Ring { p: number[]; x0: number; x1: number; y0: number; y1: number }
/** Map units once, so a new size or city only has to scale them. */
export function readLand(encoded: string[]): Ring[] {
  return encoded.map((s) => {
    const p = decodeRing(s);
    const r: Ring = { p, x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (let i = 0; i < p.length; i += 2) {
      p[i + 1] = mercY(p[i + 1]);
      r.x0 = Math.min(r.x0, p[i]); r.x1 = Math.max(r.x1, p[i]);
      r.y0 = Math.min(r.y0, p[i + 1]); r.y1 = Math.max(r.y1, p[i + 1]);
    }
    return r;
  });
}
/** Only what can be seen, and no two points closer than the eye can tell. */
export function landPath(land: Ring[], v: View): string {
  const { cx, cy, scale, size: { width: w, height: h } } = v;
  const parts: string[] = [];
  for (const turn of [-360, 0, 360]) {
    for (const r of land) {
      const left = (r.x0 + turn - cx) * scale + w / 2;
      const right = (r.x1 + turn - cx) * scale + w / 2;
      const top = (cy - r.y1) * scale + h / 2;
      const bottom = (cy - r.y0) * scale + h / 2;
      if (right < 0 || left > w || bottom < 0 || top > h || Math.max(right - left, bottom - top) < 1.5) continue;
      let px = Infinity;
      let py = Infinity;
      let d = '';
      for (let i = 0; i < r.p.length; i += 2) {
        const x = (r.p[i] + turn - cx) * scale + w / 2;
        const y = (cy - r.p[i + 1]) * scale + h / 2;
        // far outside the frame a coarse line will do: it can never reach the picture
        const far = x < -60 || x > w + 60 || y < -60 || y > h + 60;
        if (Math.abs(x - px) + Math.abs(y - py) < (far ? 24 : 1.3)) continue;
        d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
        px = x; py = y;
      }
      parts.push(`${d}Z`);
    }
  }
  return parts.join('');
}

// ---------------------------------------------------------------- pins
export type MarkerKind = 'me' | 'them' | 'both' | 'together' | 'been' | 'someday' | 'group';
/** `pins`: what a tap opens. For a home these are the places in (or right beside) that city. */
export interface Marker extends XY { key: string; kind: MarkerKind; label: string | null; pins: Pin[] }
export interface Scene { view: View; markers: Marker[]; line: string | null }

export function buildScene(input: { mine: Home | null; theirs: Home | null; pins: Pin[]; together: { label: string; lat: number; lon: number } | null; size: Size }): Scene {
  const { mine, theirs, pins, together, size } = input;
  const homes = together ? [] : [mine, theirs].filter((h): h is Home => !!h);
  const view = fitView([...pins, ...(together ? [together] : [])], homes, size);
  const markers: Marker[] = [];
  let line: string | null = null;
  if (together) markers.push({ key: 'together', kind: 'together', label: together.label, pins: [], ...toScreen(view, together) });
  else if (mine && theirs && mine.city_id === theirs.city_id) markers.push({ key: 'both', kind: 'both', label: mine.label, pins: [], ...toScreen(view, mine) });
  else {
    const at = homes.map((h) => toScreen(view, h));
    if (at.length === 2) {
      spread(at[0], at[1]);
      line = arc(at[0], at[1]);
    }
    homes.forEach((h, i) => markers.push({ key: h === mine ? 'me' : 'them', kind: h === mine ? 'me' : 'them', label: h.label, pins: [], ...at[i] }));
  }
  // been before someday, so a shared spot keeps the heart's position
  for (const pin of [...pins].sort((a, b) => a.kind.localeCompare(b.kind))) {
    const p = toScreen(view, pin);
    const hit = markers.find((m) => Math.hypot(m.x - p.x, m.y - p.y) < TOUCH);
    if (!hit) markers.push({ key: pin.key, kind: pin.kind, label: pin.label, pins: [pin], ...p });
    else {
      hit.pins.push(pin);
      if (hit.kind === 'been' || hit.kind === 'someday') { hit.kind = 'group'; hit.label = null; }
    }
  }
  return { view, markers, line };
}
/** Two homes in one region: moved apart just enough to see and tap both. */
function spread(a: XY, b: XY) {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d >= HOMES_APART) return;
  const [ux, uy] = d > 0.01 ? [(b.x - a.x) / d, (b.y - a.y) / d] : [1, 0];
  const move = (HOMES_APART - d) / 2;
  a.x -= ux * move; a.y -= uy * move; b.x += ux * move; b.y += uy * move;
}
/** A soft bow, always upwards. */
function arc(a: XY, b: XY): string {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const side = b.x >= a.x ? 1 : -1;
  const x = (a.x + b.x) / 2 + (side * (b.y - a.y) * 0.22 * d) / (d || 1);
  const y = (a.y + b.y) / 2 - (side * (b.x - a.x) * 0.22 * d) / (d || 1);
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}Q${x.toFixed(1)} ${y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

/** `name` (QA-P2-361): on a home pin, who lives there ("You", the partner's name, "You both"); `text` is then the city, shortened first when both don't fit. */
export interface Label { key: string; text: string; name?: string; x: number; y: number; width: number; height: number }
/** The names a home label starts with. Missing: the label is the city alone, as before. */
export interface HomeNames { me?: string; them?: string; both?: string }
export const NAME_SEP = ' · ';
interface Box { x: number; y: number; width: number; height: number }
const hits = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/** Under the pin, else over it, else beside it. A name with no room is left out: the list has them all. Homes go first. */
export function placeLabels(markers: Marker[], size: Size, radius: (k: MarkerKind) => number, fontScale = 1, names: HomeNames = {}): Label[] {
  const font = 12 * Math.min(fontScale, 1.6);
  const height = Math.ceil(font * 1.4 + 6);
  const taken: Box[] = markers.map((m) => { const r = radius(m.kind); return { x: m.x - r, y: m.y - r, width: 2 * r, height: 2 * r }; });
  const out: Label[] = [];
  const isHome = (m: Marker) => (m.kind === 'been' || m.kind === 'someday' || m.kind === 'group' ? 1 : 0);
  for (const m of [...markers].sort((a, b) => isHome(a) - isHome(b))) {
    if (!m.label) continue;
    const name = (m.kind === 'me' || m.kind === 'them' || m.kind === 'both' ? names[m.kind]?.trim() : '') || undefined;
    let text = m.label;
    const fits = Math.floor((size.width - 32) / (font * 0.62)); // characters that fit in the widest label
    if (name) {
      const room = fits - name.length - NAME_SEP.length;
      text = room >= 2 ? (text.length > room ? `${text.slice(0, room - 1).trimEnd()}…` : text) : '';
    }
    const chars = name ? name.length + (text ? NAME_SEP.length + text.length : 0) : text.length;
    const width = Math.min(size.width - 16, Math.ceil(chars * font * 0.62 + 16));
    const r = radius(m.kind) + 3;
    const inX = (x: number) => Math.max(8, Math.min(size.width - 8 - width, x));
    const spots: XY[] = [{ x: inX(m.x - width / 2), y: m.y + r }, { x: inX(m.x - width / 2), y: m.y - r - height }, { x: m.x + r, y: m.y - height / 2 }, { x: m.x - r - width, y: m.y - height / 2 }];
    const spot = spots.find((s) => s.x >= 4 && s.y >= 4 && s.x + width <= size.width - 4 && s.y + height <= size.height - 4 && !taken.some((t) => hits(t, { ...s, width, height })));
    if (!spot) continue;
    const box = { ...spot, width, height };
    taken.push(box);
    out.push({ key: m.key, text, ...(name ? { name } : null), ...box });
  }
  return out;
}
