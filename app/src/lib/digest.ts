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
  hearts: number; hugs: number; heartbeats: number; letters: number; tuckedIn: boolean;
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
  if (d.tuckedIn) parts.push('tucked you in');
  const vibe = d.vibe ?? null;
  if (!parts.length && !vibe) return null;
  const sentence = parts.length ? `While you slept, ${name} ${joinList(parts)}.` : `While you slept, ${name} checked in.`;
  return { sentence, vibeLine: vibe ? `Last vibe: ${vibe.label}` : null, note: vibe?.note?.trim() ? vibe.note.trim() : null };
}
