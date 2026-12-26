import { formatClockAt } from './clockFormat';
// Fall asleep together: pure helpers. No network is needed for both phones to breathe together: the phase comes from the wall clock.
export const BREATH_MS = 4000;
/** 0..1 position in the shared 4 s breathing loop; identical on both phones to within clock skew. */
export const breathPhase = (nowMs: number): number => ((nowMs % BREATH_MS) + BREATH_MS) % BREATH_MS / BREATH_MS;
/** 0..1 lung fill for a phase: smooth in on the first half, out on the second. */
export const breathFill = (phase: number): number => 0.5 - 0.5 * Math.cos(phase * 2 * Math.PI);
/** "breathe in" for the rising half, "and out" for the falling half. */
export const breathWord = (phase: number): string => (phase < 0.5 ? 'breathe in…' : 'and out…');

/** Whether the ring can stay part of the page's backdrop. That is drawn for a tall phone; in a low or wide window
 *  it would land on the buttons or off the page, so it is drawn with the Mochis there (QA-P2-252). */
export const ringInBackdrop = (width: number, height: number): boolean => width < 600 && height >= width * 1.9;

export const DIM_MS = 8 * 60_000;
export const DIM_MAX = 0.7;
/** Black overlay opacity after `elapsedMs` of falling asleep: linear 0 -> 70% over 8 minutes. */
export const dimOpacity = (elapsedMs: number): number => Math.min(DIM_MAX, Math.max(0, elapsedMs / DIM_MS) * DIM_MAX);
export const dimMinutesLeft = (elapsedMs: number): number => Math.max(0, Math.ceil((DIM_MS - elapsedMs) / 60_000));

/** "11:48 pm" in a time zone. */
export function clockIn(now: Date, tz: string, use24 = false): string {
  try { return formatClockAt(now, tz, use24); } catch { return ''; }
}

/** "Week of Nov 23" from a YYYY-MM-DD week_start. */
export function weekLabel(weekStart: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(weekStart);
  if (!m) return '';
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1];
  return mon ? `Week of ${mon} ${Number(m[3])}` : '';
}
export const MAX_SWAPS = 2;
export const swapsLeft = (swaps: number): number => Math.max(0, MAX_SWAPS - swaps);
