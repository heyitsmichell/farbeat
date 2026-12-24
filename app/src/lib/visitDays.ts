// Pure helpers for Day by day. A day is a 'YYYY-MM-DD' key on the calendar of the visit's zone.
import type { VisitData, VisitItem } from './visitApi';
import { dayDiff, instantToZoned, MAX_STAY_DAYS, shiftDate, sortIdeas, type DateParts } from './visitLogic';

export type DayKind = 'ordinary' | 'special';
/** The two fields visit_day_set replaces together. */
export type DayValue = { kind: string | null; note: string | null };

export const OPEN_END_DAYS = 14;
export const DAY_NOTE_MAX = 160;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad = (n: number) => String(n).padStart(2, '0');

export const dayKey = (p: DateParts): string => `${p.y}-${pad(p.m)}-${pad(p.d)}`;

export function keyParts(key: string): DateParts {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
}

/** The calendar day of an instant in `tz`. */
export const dayKeyOf = (at: Date, tz: string): string => dayKey(instantToZoned(at, tz));

/** Days that have a pinned idea, a tag or a note. */
export function markedDays(items: VisitItem[], days: VisitData['days']): string[] {
  const pinned = items.filter((i) => i.kind === 'idea' && i.day).map((i) => i.day as string);
  const tagged = days.filter((d) => d.kind || d.note).map((d) => d.day);
  return [...new Set([...pinned, ...tagged])].sort();
}

/** Arrive to leave, both included. With no leave time: two weeks, plus any later day with something on it. */
export function visitDays(arriveAt: string, leaveAt: string | null, tz: string, marked: string[] = []): string[] {
  const first = keyParts(dayKeyOf(new Date(arriveAt), tz));
  const last = leaveAt ? keyParts(dayKeyOf(new Date(leaveAt), tz)) : null;
  const span = last ? Math.min(Math.max(dayDiff(first, last), 0), MAX_STAY_DAYS) + 1 : OPEN_END_DAYS;
  const out = Array.from({ length: span }, (_, n) => dayKey(shiftDate(first, { days: n })));
  if (last) return out;
  const end = out[out.length - 1];
  const later = marked.filter((k) => k > end).sort();
  return [...out, ...later];
}

export const initialDay = (days: string[], today: string): string => (days.includes(today) ? today : days[0]);

/** The chosen day if it is still there, else the closest one (the earlier of two). */
export function nearestDay(days: string[], chosen: string): string {
  if (days.includes(chosen)) return chosen;
  const from = keyParts(chosen);
  const distance = (k: string) => Math.abs(dayDiff(from, keyParts(k)));
  return days.reduce((best, k) => (distance(k) < distance(best) ? k : best), days[0]);
}

/** Pinned ideas by day: open ones first, then done. */
export function pinnedByDay(items: VisitItem[]): Map<string, VisitItem[]> {
  const out = new Map<string, VisitItem[]>();
  for (const item of sortIdeas(items)) {
    if (!item.day) continue;
    out.set(item.day, [...(out.get(item.day) ?? []), item]);
  }
  return out;
}

export const unpinnedIdeas = (items: VisitItem[]): VisitItem[] => sortIdeas(items).filter((i) => !i.day && !i.done);

/** What the list of unpinned ideas says when it has nothing to offer. */
export function noUnpinnedText(items: VisitItem[]): string {
  return items.some((i) => i.kind === 'idea') ? 'Every idea has a day already.' : 'No ideas yet. Add one first.';
}

export function dayValue(days: VisitData['days'], key: string): DayValue {
  const row = days.find((d) => d.day === key);
  return { kind: row?.kind ?? null, note: row?.note ?? null };
}

/** Change one field of a day and keep the other. A day with neither has no row. */
export function withDayValue(data: VisitData, visitId: string, key: string, patch: Partial<DayValue>): VisitData {
  if (data.visit?.id !== visitId) return data;
  const next = { ...dayValue(data.days, key), ...patch };
  const others = data.days.filter((d) => d.day !== key);
  const days = next.kind || next.note ? [...others, { visit_id: visitId, day: key, ...next }] : others;
  return { ...data, days };
}

export const cleanNote = (raw: string): string | null => raw.trim() || null;

/** True when saving `mine` would replace words that appeared after I started writing. */
export function noteConflict(opened: string | null, current: string | null, mine: string | null): boolean {
  return current !== opened && current !== mine;
}

// ---- labels

const weekdayOf = (p: DateParts) => WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];

/** "Fri" and "25" for a chip. */
export function chipParts(key: string): { weekday: string; date: string } {
  const p = keyParts(key);
  return { weekday: weekdayOf(p).slice(0, 3), date: String(p.d) };
}

/** "Fri 25 Dec" */
export function shortDay(key: string): string {
  const p = keyParts(key);
  return `${weekdayOf(p).slice(0, 3)} ${p.d} ${MONTH_NAMES[p.m - 1].slice(0, 3)}`;
}

/** "Friday 25 December" */
export function longDay(key: string): string {
  const p = keyParts(key);
  return `${weekdayOf(p)} ${p.d} ${MONTH_NAMES[p.m - 1]}`;
}

export const ideaCount = (n: number): string => `${n} ${n === 1 ? 'idea' : 'ideas'}`;

export function dayA11yLabel(key: string, o: { goodbye: boolean; ideas: number }): string {
  return [longDay(key), o.goodbye ? 'goodbye day' : '', ideaCount(o.ideas)].filter(Boolean).join(', ');
}

// ---- saving

/** Runs tasks one after the other; a failed one does not stop the next. */
export function createSerial() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const next = tail.then(task);
    tail = next.catch(() => {});
    return next;
  };
}

export type DayIo = {
  /** Stop fetches that could overwrite what is about to be written. */
  cancel: () => Promise<unknown>;
  read: (key: string) => DayValue;
  write: (key: string, patch: Partial<DayValue>) => void;
  send: (key: string, value: DayValue) => Promise<void>;
  /** Nothing is waiting any more. */
  settled: () => void;
};

/** Tags show at once and are sent in the order tapped. Notes show only after the server took them. */
export function createDayWriter(io: DayIo) {
  const serial = createSerial();
  const tags = new Map<string, { latest: number; confirmed: string | null }>();
  let waiting = 0;

  const run = async (task: () => Promise<void>) => {
    waiting += 1;
    try {
      await serial(task);
    } finally {
      waiting -= 1;
      if (!waiting) io.settled();
    }
  };

  const setKind = (key: string, kind: DayKind | null) => {
    const tag = tags.get(key) ?? { latest: 0, confirmed: io.read(key).kind };
    tags.set(key, tag);
    tag.latest += 1;
    const seq = tag.latest;
    const newest = () => seq === tag.latest;
    const shown = io.cancel().then(() => {
      if (newest()) io.write(key, { kind });
    });
    return run(async () => {
      await shown;
      await io.cancel();
      try {
        await io.send(key, { kind, note: io.read(key).note });
        tag.confirmed = kind;
        if (newest()) io.write(key, { kind });
      } catch (e) {
        if (newest()) io.write(key, { kind: tag.confirmed });
        throw e;
      } finally {
        if (newest()) tags.delete(key);
      }
    });
  };

  const setNote = (key: string, note: string | null) => run(async () => {
    await io.cancel();
    await io.send(key, { kind: io.read(key).kind, note });
    io.write(key, { note });
  });

  return { setKind, setNote };
}

/**
 * Scroll offset that centres one of `count` fixed-size days, or null while the list's own size is unknown
 * (scrollToIndex would then shift the first day off the edge). `padEnd` is everything after the last day.
 */
export function dayScrollOffset({ index, size, gap, visible, count, padStart = 0, padEnd = 0 }: {
  index: number; size: number; gap: number; visible: number; count: number; padStart?: number; padEnd?: number;
}): number | null {
  if (visible <= 0 || count <= 0) return null;
  const max = Math.max(0, padStart + count * (size + gap) + padEnd - visible);
  return Math.min(max, Math.max(0, padStart + index * (size + gap) - (visible - size) / 2));
}
