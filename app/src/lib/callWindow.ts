// Pure "good time to call" logic: overlap of both partners' awake windows, in MY local clock, for the rest of today.
import { isInSleepWindow, localMinutes } from './time';

export const STEP = 15; // minutes
export type Range = { start: number; end: number }; // minutes since MY local midnight, end exclusive (<= 1440)
export type Person = { tz: string; sleepStart?: string | null; sleepEnd?: string | null };

const DEF_START = '23:00';
const DEF_END = '07:00';

function awakeAt(p: Person, at: Date): boolean {
  return !isInSleepWindow(at, p.tz, p.sleepStart || DEF_START, p.sleepEnd || DEF_END);
}

function merge(slots: boolean[]): Range[] {
  const out: Range[] = [];
  let from = -1;
  slots.forEach((on, i) => {
    if (on && from < 0) from = i;
    if ((!on || i === slots.length - 1) && from >= 0) { out.push({ start: from * STEP, end: (on ? i + 1 : i) * STEP }); from = -1; }
  });
  return out;
}

export type CallWindow = { mine: Range[]; theirs: Range[]; shared: Range[]; best: Range | null; nowMin: number };

/** Awake ranges (mine, theirs, shared) across my local day. `shared` only covers slots not yet over. */
export function callWindow(now: Date, me: Person, partner: Person): CallWindow {
  const nowMin = localMinutes(now, me.tz);
  const dayStart = now.getTime() - nowMin * 60_000 - (now.getTime() % 60_000);
  const slots = 1440 / STEP;
  const mine: boolean[] = []; const theirs: boolean[] = []; const both: boolean[] = [];
  for (let i = 0; i < slots; i++) {
    const at = new Date(dayStart + (i * STEP + 1) * 60_000);
    const a = awakeAt(me, at); const b = awakeAt(partner, at);
    mine.push(a); theirs.push(b);
    both.push(a && b && (i + 1) * STEP > nowMin);
  }
  const shared = merge(both);
  const best = shared.reduce<Range | null>((m, r) => (!m || r.end - r.start > m.end - m.start ? r : m), null);
  return { mine: merge(mine), theirs: merge(theirs), shared, best, nowMin };
}

export function clockLabel(min: number): string {
  const m = min % 1440; const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

export function rangeLabel(r: Range): string {
  return `${clockLabel(r.start)}–${clockLabel(r.end === 1440 ? 0 : r.end)}`;
}

export const NO_OVERLAP = 'No shared awake hours today';

/** Headline for the card: the best shared range, or the no-overlap line. */
export function callHeadline(w: CallWindow): string {
  return w.best ? rangeLabel(w.best) : NO_OVERLAP;
}
