// Phase 4b "Moments" pure helpers: touch patterns, cargo, guess rounds. No I/O here (see moments4bApi.ts / moments4bHooks.ts).
// Validation mirrors the server (20261127000009_moments.sql); the server stays the boundary.
import type { HapticEvent } from '../../modules/couple-haptics';

// ---- touch patterns
export const PATTERN_COLORS = ['blush', 'butter', 'lavender', 'sky', 'mint', 'rose'] as const;
export type PatternColor = (typeof PATTERN_COLORS)[number];
export type Pulse = { on_ms: number; off_ms: number };
export const MAX_PULSES = 12;
export const MIN_MS = 30;
export const MAX_PULSE_MS = 1200;
export const MAX_TOTAL_MS = 6000;
export const MAX_NAME = 24;
export const MAX_PATTERNS = 12;

export type TouchPattern = { id: string; name: string; color: PatternColor; pattern: Pulse[]; created_by?: string | null };
/** Built-in default (p_pattern_id null on the server): name Heart, blush, 120/120 + 120/600. */
export const DEFAULT_HEART: Pulse[] = [{ on_ms: 120, off_ms: 120 }, { on_ms: 120, off_ms: 600 }];

export const isPatternColor = (v: unknown): v is PatternColor => typeof v === 'string' && (PATTERN_COLORS as readonly string[]).includes(v);
const inRange = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= MIN_MS && n <= MAX_PULSE_MS;

export function patternTotalMs(p: Pulse[]): number {
  return p.reduce((s, x) => s + x.on_ms + x.off_ms, 0);
}

/** null when valid, else a short reason. */
export function validatePattern(p: unknown): string | null {
  if (!Array.isArray(p) || p.length < 1) return 'Tap at least one pulse.';
  if (p.length > MAX_PULSES) return `At most ${MAX_PULSES} pulses.`;
  for (const x of p) {
    if (!x || !inRange((x as Pulse).on_ms) || !inRange((x as Pulse).off_ms)) return 'Each pulse and gap must be between 30 and 1200 ms.';
  }
  if (patternTotalMs(p as Pulse[]) > MAX_TOTAL_MS) return 'That one is longer than 6 seconds.';
  return null;
}

export function validateName(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Give it a name.';
  if (n.length > MAX_NAME) return `Names are up to ${MAX_NAME} characters.`;
  return null;
}

export const canSavePattern = (name: string, color: unknown, p: Pulse[]) => validateName(name) === null && isPatternColor(color) && validatePattern(p) === null;

const clampMs = (n: number) => Math.round(Math.min(MAX_PULSE_MS, Math.max(MIN_MS, n)));
const TRAILING_OFF = 300;

/** Raw press recording (ms timestamps) -> pulses. on = press length, off = gap to next press (last gets a short rest). Fits 12 pulses / 6 s. */
export function pressesToPattern(presses: { down: number; up: number }[]): Pulse[] {
  const ps = presses.filter((p) => Number.isFinite(p.down) && Number.isFinite(p.up) && p.up >= p.down).sort((a, b) => a.down - b.down);
  const out: Pulse[] = [];
  let total = 0;
  for (let i = 0; i < ps.length && out.length < MAX_PULSES; i++) {
    const on = clampMs(ps[i].up - ps[i].down);
    const off = i + 1 < ps.length ? clampMs(ps[i + 1].down - ps[i].up) : TRAILING_OFF;
    if (total + on + off > MAX_TOTAL_MS) break;
    out.push({ on_ms: on, off_ms: off });
    total += on + off;
  }
  return out;
}

/** Pulses -> couple-haptics events (t_ms from start, vibrate for on_ms). */
export function patternToEvents(p: Pulse[], intensity = 0.85): HapticEvent[] {
  let t = 0;
  return p.map((x) => { const e = { t_ms: t, dur_ms: x.on_ms, intensity }; t += x.on_ms + x.off_ms; return e; });
}

/** Coerce a server/broadcast payload into pulses (drops malformed), never throws. */
export function parsePulses(v: unknown): Pulse[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x) => x && typeof x.on_ms === 'number' && typeof x.off_ms === 'number').map((x) => ({ on_ms: x.on_ms, off_ms: x.off_ms }));
}

// ---- broadcast payloads
export type IncomingTouchEvent = { id: string; patternId: string | null; name: string; color: PatternColor; pattern: Pulse[]; senderId: string };
export function parseTouch(p: unknown): IncomingTouchEvent | null {
  const o = p as { id?: unknown; pattern_id?: unknown; name?: unknown; color?: unknown; pattern?: unknown; sender_id?: unknown } | null;
  if (!o || typeof o.id !== 'string' || typeof o.sender_id !== 'string' || typeof o.name !== 'string') return null;
  const pattern = parsePulses(o.pattern);
  if (!pattern.length) return null;
  return { id: o.id, patternId: typeof o.pattern_id === 'string' ? o.pattern_id : null, name: o.name, color: isPatternColor(o.color) ? o.color : 'blush', pattern, senderId: o.sender_id };
}

export type CargoKind = 'paper_star' | 'tiny_letter' | 'pressed_flower' | 'ticket_stub' | 'seashell' | 'origami_crane' | 'moon_charm' | 'tea_bag' | 'sticker_heart' | 'postcard' | 'button' | 'ribbon';
export const CARGO_KINDS: CargoKind[] = ['paper_star', 'tiny_letter', 'pressed_flower', 'ticket_stub', 'seashell', 'origami_crane', 'moon_charm', 'tea_bag', 'sticker_heart', 'postcard', 'button', 'ribbon'];
export const CARGO_LABEL: Record<CargoKind, string> = {
  paper_star: 'paper star', tiny_letter: 'tiny letter', pressed_flower: 'pressed flower', ticket_stub: 'ticket stub', seashell: 'seashell', origami_crane: 'origami crane',
  moon_charm: 'moon charm', tea_bag: 'tea bag', sticker_heart: 'sticker heart', postcard: 'postcard', button: 'button', ribbon: 'ribbon',
};
export const isCargoKind = (v: unknown): v is CargoKind => typeof v === 'string' && (CARGO_KINDS as string[]).includes(v);
/** "a paper star", "an origami crane". Unknown kinds read as "something small". */
export function cargoPhrase(kind: string): string {
  if (!isCargoKind(kind)) return 'something small';
  const l = CARGO_LABEL[kind];
  return `${/^[aeiou]/.test(l) ? 'an' : 'a'} ${l}`;
}

export type CargoItem = { id: string; kind: string; earned_at: string; earned_by: string | null; reason: string | null };
export type CargoGroup = { kind: string; count: number; items: CargoItem[]; latest: string };
/** Group by kind with counts; groups ordered by most recently earned, items newest first. */
export function groupCargo(items: CargoItem[]): CargoGroup[] {
  const m = new Map<string, CargoItem[]>();
  for (const it of items) m.set(it.kind, [...(m.get(it.kind) ?? []), it]);
  return [...m.entries()]
    .map(([kind, list]) => {
      const sorted = [...list].sort((a, b) => Date.parse(b.earned_at) - Date.parse(a.earned_at));
      return { kind, count: sorted.length, items: sorted, latest: sorted[0].earned_at };
    })
    .sort((a, b) => Date.parse(b.latest) - Date.parse(a.latest));
}
export const cargoTotal = (items: CargoItem[]) => items.length;
export const countLabel = (n: number) => (n > 1 ? `×${n}` : '');
export function parseCargoEarned(p: unknown): { id: string; kind: string; reason: string | null; earnedBy: string | null } | null {
  const o = p as { id?: unknown; kind?: unknown; reason?: unknown; earned_by?: unknown } | null;
  if (!o || typeof o.id !== 'string' || typeof o.kind !== 'string') return null;
  return { id: o.id, kind: o.kind, reason: typeof o.reason === 'string' ? o.reason : null, earnedBy: typeof o.earned_by === 'string' ? o.earned_by : null };
}

// ---- guess my answer
export type GameRound = {
  id: string; asker_id: string; question: string; options: string[]; asker_choice: number | null; guess_choice: number | null;
  correct: boolean | null; created_at: string; guessed_at: string | null; cancelled_at: string | null;
};
export type RoundStatus = 'waiting' | 'incoming' | 'knew' | 'missed' | 'cancelled';
/** waiting = my open round; incoming = partner's open round for me. */
export function roundStatus(r: GameRound, myId: string): RoundStatus {
  if (r.cancelled_at) return 'cancelled';
  if (r.guessed_at || (r.correct !== null && r.correct !== undefined)) return r.correct ? 'knew' : 'missed';
  return r.asker_id === myId ? 'waiting' : 'incoming';
}
export function openRounds(rounds: GameRound[], myId: string): { mine: GameRound | null; theirs: GameRound | null } {
  let mine: GameRound | null = null; let theirs: GameRound | null = null;
  for (const r of rounds) {
    const s = roundStatus(r, myId);
    if (s === 'waiting' && !mine) mine = r;
    if (s === 'incoming' && !theirs) theirs = r;
  }
  return { mine, theirs };
}
export function roundLine(r: GameRound, myId: string, partnerName: string): string {
  const s = roundStatus(r, myId);
  const mineAsked = r.asker_id === myId;
  if (s === 'cancelled') return 'Put away';
  if (s === 'waiting') return `Waiting for ${partnerName}`;
  if (s === 'incoming') return `${partnerName} asked you something`;
  if (s === 'knew') return mineAsked ? `${partnerName} knew it` : 'You knew it';
  const g = r.guess_choice !== null ? r.options[r.guess_choice] : undefined;
  const a = r.asker_choice !== null ? r.options[r.asker_choice] : undefined;
  if (mineAsked) return g && a ? `${partnerName} guessed “${g}”. Your answer was “${a}”.` : `${partnerName} guessed a different answer`;
  return g && a ? `You guessed “${g}”. ${partnerName}’s answer was “${a}”.` : 'You guessed a different answer';
}

export const MAX_QUESTION = 140;
export const MAX_OPTION = 60;
/** Custom question: 1-140 chars, 2-4 options (1-60 chars, trimmed, blanks dropped). */
export function cleanCustom(question: string, options: string[]): { ok: true; question: string; options: string[] } | { ok: false; error: string } {
  const q = question.trim();
  const o = options.map((x) => x.trim()).filter(Boolean);
  if (!q || q.length > MAX_QUESTION) return { ok: false, error: 'Write a question up to 140 characters.' };
  if (o.length < 2 || o.length > 4) return { ok: false, error: 'Give it two to four answers.' };
  if (o.some((x) => x.length > MAX_OPTION)) return { ok: false, error: 'Keep each answer under 60 characters.' };
  return { ok: true, question: q, options: o };
}

export type GameQuestion = { id: string; body: string; options: string[] };
/** Seeded shuffle (mulberry32) so "another one" is stable and testable. */
export function shuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Warm, plain explanation of why the plane picked something up. Unknown reasons stay generic. */
export function cargoReason(reason: string | null): string {
  switch (reason) {
    case 'hearts_10': return 'Picked up after another ten hearts between you';
    case 'prompt_week': return 'You both answered this week’s question';
    case 'hold_hands': return 'You held hands across the distance';
    case 'letter_opened': return 'A letter was opened';
    case 'visit': return 'Brought back from a visit';
    default: return 'Picked up along the way';
  }
}
