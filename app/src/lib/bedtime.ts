// Pure bedtime / partner-asleep / countdown-phase decisions (no React, no storage) so they are easy to test.
import { formatClockMinutes } from './clockFormat';
import { isInSleepWindow, localMinutes, parseClock } from './time';

/** Bedtime is on when the pref is on and now is inside MY sleep window (ambient loops rest). */
export function bedtimeActive(a: { now: Date; tz: string; start?: string | null; end?: string | null; pref: boolean }): boolean {
  if (!a.pref || !a.start || !a.end) return false;
  return isInSleepWindow(a.now, a.tz, a.start, a.end);
}

/** "Bedtime · until 07:30" (or "7:30 am") chip text. */
export function bedtimeChip(end: string, use24 = true): string { return `Bedtime · until ${formatClockMinutes(parseClock(end), use24)}`; }

/** Partner is asleep when their vibe says so or their local time is inside their sleep window. */
export function partnerAsleep(a: { vibe?: string | null; now: Date; tz: string; start?: string | null; end?: string | null }): boolean {
  if (a.vibe === 'sleeping') return true;
  return !!a.start && !!a.end && isInSleepWindow(a.now, a.tz, a.start, a.end);
}

/** "1:12 am, up at 7:30 am" (their local time + their real wake time). No wake time known -> just the time; never guessed. */
export function asleepLine(a: { now: Date; tz: string; end?: string | null; use24?: boolean }): string {
  const u = a.use24 ?? false;
  const t = formatClockMinutes(localMinutes(a.now, a.tz), u);
  if (!a.end) return t;
  return `${t}, up at ${formatClockMinutes(parseClock(a.end), u)}`;
}

export type CountdownPhase = 'none' | 'far' | 'week' | 'today' | 'past';

const dayNum = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);

/** By calendar day on this device: far (7+ days), week (1 to 6), today (landing day), past (visit day is over), none. */
export function countdownPhase(now: Date, visit: Date | null): CountdownPhase {
  if (!visit || !Number.isFinite(visit.getTime())) return 'none';
  const diff = dayNum(visit) - dayNum(now);
  if (diff < 0) return 'past';
  if (diff === 0) return 'today';
  return diff < 7 ? 'week' : 'far';
}

/** Whole calendar days to go (0 on the day). */
export function daysToGo(now: Date, visit: Date): number { return Math.max(0, dayNum(visit) - dayNum(now)); }
