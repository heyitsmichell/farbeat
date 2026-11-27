// Pure bedtime / partner-asleep / countdown-phase decisions (no React, no storage) so they are easy to test.
import { isInSleepWindow, localMinutes, parseClock } from './time';

/** Bedtime is on when the pref is on and now is inside MY sleep window (ambient loops rest). */
export function bedtimeActive(a: { now: Date; tz: string; start?: string | null; end?: string | null; pref: boolean }): boolean {
  if (!a.pref || !a.start || !a.end) return false;
  return isInSleepWindow(a.now, a.tz, a.start, a.end);
}

/** "Bedtime · until 07:30" chip text. */
export function bedtimeChip(end: string): string { return `Bedtime · until ${end.slice(0, 5)}`; }

/** Partner is asleep when their vibe says so or their local time is inside their sleep window. */
export function partnerAsleep(a: { vibe?: string | null; now: Date; tz: string; start?: string | null; end?: string | null }): boolean {
  if (a.vibe === 'sleeping') return true;
  return !!a.start && !!a.end && isInSleepWindow(a.now, a.tz, a.start, a.end);
}

function clock12(mins: number): string {
  const h = Math.floor(mins / 60) % 24; const m = mins % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/** "1:12 am, up at 7:30 am" (their local time + their real wake time). No wake time known -> just the time; never guessed. */
export function asleepLine(a: { now: Date; tz: string; end?: string | null }): string {
  const t = clock12(localMinutes(a.now, a.tz));
  if (!a.end) return t;
  return `${t}, up at ${clock12(parseClock(a.end))}`;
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
