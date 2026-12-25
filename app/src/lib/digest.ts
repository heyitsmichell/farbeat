// "While you slept": pure window + summary logic (no React, no storage, no network).
import { localMinutes, parseClock } from './time';

export type WakeWindow = { startMs: number; endMs: number; wakeDay: string };

/** Local calendar day "YYYY-MM-DD" of an instant in `tz`. */
export function localDay(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

/**
 * My most recent sleep window, viewed from `now`: [start, end] where end is the latest sleep_end at or before now.
 * Null when no window is set, I am still inside it, or the wake-up was more than (default 6 h) `maxHoursAfter` ago.
 * Handles windows that cross midnight and any IANA zone (minutes are measured on the zone's own clock).
 */
export function wakeWindow(now: Date, tz: string, start?: string | null, end?: string | null, maxHoursAfter = 6): WakeWindow | null {
  if (!start || !end) return null;
  const s = parseClock(start); const e = parseClock(end);
  if (s === e) return null;
  const dur = (e - s + 1440) % 1440;
  const sinceWake = (localMinutes(now, tz) - e + 1440) % 1440;
  if (sinceWake > maxHoursAfter * 60) return null;
  // Still inside the sleep window right now: it has not ended yet.
  if (sinceWake >= 1440 - dur) return null;
  const minuteMs = now.getTime() - (now.getTime() % 60_000);
  const endMs = minuteMs - sinceWake * 60_000;
  return { startMs: endMs - dur * 60_000, endMs, wakeDay: localDay(endMs, tz) };
}

export const inWindow = (iso: string, w: { startMs: number; endMs: number }): boolean => {
  const t = Date.parse(iso);
  return Number.isFinite(t) && t >= w.startMs && t <= w.endMs;
};

export type DigestInput = {
  hearts: number; hugs: number; heartbeats: number; letters: number; videos?: number; tuckedIn: boolean;
  vibe?: { label: string; note?: string | null } | null;
};
export type Digest = { sentence: string; vibeLine: string | null; note: string | null };

function joinList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Turn what the partner did into one sentence. Null when nothing happened (we never report an empty night). */
export function summarizeDigest(name: string, d: DigestInput): Digest | null {
  const parts: string[] = [];
  if (d.hearts > 0) parts.push(`sent ${d.hearts === 1 ? 'a heart' : `${d.hearts} hearts`}`);
  if (d.hugs > 0) parts.push(`sent ${d.hugs === 1 ? 'a hug' : `${d.hugs} hugs`}`);
  if (d.heartbeats > 0) parts.push(`sent ${d.heartbeats === 1 ? 'a heartbeat' : `${d.heartbeats} heartbeats`}`);
  if (d.letters > 0) parts.push(`left you ${d.letters === 1 ? 'a letter' : `${d.letters} letters`}`);
  if (d.videos) parts.push(`sent ${d.videos === 1 ? 'a little video' : `${d.videos} little videos`}`);
  if (d.tuckedIn) parts.push('tucked you in');
  const vibe = d.vibe ?? null;
  if (!parts.length && !vibe) return null;
  const sentence = parts.length ? `While you slept, ${name} ${joinList(parts)}.` : `While you slept, ${name} checked in.`;
  return { sentence, vibeLine: vibe ? `Last vibe: ${vibe.label}` : null, note: vibe?.note?.trim() ? vibe.note.trim() : null };
}

// ---------------------------------------------------------------- "While you were away" + date moments
export const AWAY_MIN_MS = 8 * 3_600_000;
export type AwaySummary = { hearts: number; hugs: number; heartbeats: number; touches: number; doodles: number; voices: number; letters: number; videos?: number; answeredPrompt: boolean };
export type AwayRow = { key: 'hearts' | 'hugs' | 'heartbeats' | 'touches' | 'doodles' | 'voices' | 'letters' | 'videos' | 'prompt'; label: string; route: string };

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : `${n} ${many}`);

/** Rows for the card, plural-aware, each with the screen it opens. Empty when nothing arrived. */
export function awayRows(s: AwaySummary): AwayRow[] {
  const rows: AwayRow[] = [];
  if (s.hearts > 0) rows.push({ key: 'hearts', label: plural(s.hearts, 'A heart', 'hearts'), route: '/(tabs)' });
  if (s.hugs > 0) rows.push({ key: 'hugs', label: plural(s.hugs, 'A hug', 'hugs'), route: '/(tabs)' });
  if (s.heartbeats > 0) rows.push({ key: 'heartbeats', label: plural(s.heartbeats, 'A heartbeat', 'heartbeats'), route: '/heartbeat-play' });
  if (s.touches > 0) rows.push({ key: 'touches', label: plural(s.touches, 'A touch', 'touches'), route: '/touches' });
  if (s.doodles > 0) rows.push({ key: 'doodles', label: plural(s.doodles, 'A doodle', 'doodles'), route: '/doodle' });
  if (s.voices > 0) rows.push({ key: 'voices', label: plural(s.voices, 'A voice note', 'voice notes'), route: '/voice' });
  if (s.letters > 0) rows.push({ key: 'letters', label: plural(s.letters, 'A letter', 'letters'), route: '/letters' });
  if (s.videos) rows.push({ key: 'videos', label: plural(s.videos, 'A little video', 'little videos'), route: '/video' });
  if (s.answeredPrompt) rows.push({ key: 'prompt', label: 'Answered today’s question', route: '/prompt/today' });
  return rows;
}

/** Show the away card only after 8 h or more away, with something to show, never beside the wake digest, and once per away period. */
export function shouldShowAway(a: { awayMs: number | null; itemCount: number; digestShowing: boolean; dismissed: boolean }): boolean {
  if (a.digestShowing || a.dismissed) return false;
  if (a.awayMs == null || a.awayMs < AWAY_MIN_MS) return false;
  return a.itemCount > 0;
}

export type YMD = { y: number; m: number; d: number };
export function ymdOf(ms: number, tz: string): YMD {
  const [y, m, d] = localDay(ms, tz).split('-').map(Number);
  return { y, m, d };
}
const isLeap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Is `today` the yearly day for month/day? A Feb 29 date is celebrated on Feb 28 in non-leap years. */
export function isYearlyDay(month: number, day: number, today: YMD): boolean {
  if (month === 2 && day === 29 && !isLeap(today.y)) return today.m === 2 && today.d === 28;
  return today.m === month && today.d === day;
}

/** Whole years together on `today` if it is the anniversary and at least a year in, else null. `since` is "YYYY-MM-DD". */
export function anniversaryYears(since: string | null | undefined, today: YMD): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(since ?? '');
  if (!m) return null;
  const years = today.y - Number(m[1]);
  if (years < 1 || !isYearlyDay(Number(m[2]), Number(m[3]), today)) return null;
  return years;
}

export const anniversaryTitle = (years: number): string => `${years === 1 ? '1 year' : `${years} years`} since you got together`;

/** Birthdays are judged on the birthday person's own calendar day (pass their timezone). */
export function isBirthday(month: number | null | undefined, day: number | null | undefined, nowMs: number, tz: string): boolean {
  return month != null && day != null && isYearlyDay(month, day, ymdOf(nowMs, tz));
}
