// Thinking-of-you tap counters (F1). The counter resets at the SENDER's local midnight.

/** "YYYY-MM-DD" of `at` in `tz`. */
export function localDayKey(at: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

export function todayTapCount(createdAts: (string | Date)[], tz: string, now: Date = new Date()): number {
  const key = localDayKey(now, tz);
  return createdAts.reduce((n, c) => n + (localDayKey(new Date(c), tz) === key ? 1 : 0), 0);
}

/** Server count wins when present (monotonic within a day); otherwise optimistic +1. */
export function nextTapCount(current: number, serverCount?: number | null): number {
  return typeof serverCount === 'number' ? Math.max(serverCount, 0) : current + 1;
}

export function tapLabel(count: number): string {
  return count <= 0 ? 'Send a heart' : `${count} today`;
}

/** Show the "felt it" line only when I have sent a heart today and it was felt today (my local day). */
export function showFeltLine(feltAtIso: string | null | undefined, myTodayCount: number, tz: string, now: Date = new Date()): boolean {
  if (!feltAtIso || myTodayCount <= 0) return false;
  return localDayKey(new Date(feltAtIso), tz) === localDayKey(now, tz);
}
