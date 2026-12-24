// Past visits: the words on each card (the get_visit_history call lives in visitApi).
import { datePartsOf, dayDiff, shiftDate, type DateParts } from './visitLogic';
import { MONTHS } from '../components/visit/format';
import type { PastVisit } from './visitApi';
import type { Pastel } from '../ui';

export { getVisitHistory, type PastVisit, type VisitHistory } from './visitApi';

const PASTELS: Pastel[] = ['butter', 'mint', 'sky', 'lavender', 'blush'];
export const pastelAt = (i: number): Pastel => PASTELS[i % PASTELS.length];

/** Place first, else title. The title gets its own small line only when it adds something. */
export function visitHeading(v: Pick<PastVisit, 'place' | 'title'>): { heading: string; sub: string | null } {
  const place = v.place?.trim() || null;
  const title = v.title?.trim() || null;
  return { heading: place ?? title ?? 'A visit', sub: place && title && title !== place ? title : null };
}

const monthDay = (p: DateParts) => `${MONTHS[p.m - 1]} ${p.d}`;

/** "Aug 8 to Aug 16, 2026" in the device zone. The server counts nights in the place's zone, so it wins. */
export function visitDates(v: Pick<PastVisit, 'arrive' | 'leave' | 'nights'>): string {
  const from = datePartsOf(new Date(v.arrive));
  let to = v.leave ? datePartsOf(new Date(v.leave)) : from;
  if (v.leave && v.nights !== null && dayDiff(from, to) !== v.nights) to = shiftDate(from, { days: v.nights });
  const end = `${monthDay(to)}, ${to.y}`;
  if (dayDiff(from, to) === 0) return end;
  return `${from.y === to.y ? monthDay(from) : `${monthDay(from)}, ${from.y}`} to ${end}`;
}

const count = (n: number | null, one: string, many: string) => (n && n > 0 ? `${n} ${n === 1 ? one : many}` : null);

/** "8 nights · 5 ideas done" and "14 memories"; unknown or zero parts are left out. */
export function visitLines(v: Pick<PastVisit, 'nights' | 'ideas_done' | 'memories'>): string[] {
  const stay = [count(v.nights, 'night', 'nights'), count(v.ideas_done, 'idea done', 'ideas done')].filter(Boolean).join(' · ');
  return [stay, count(v.memories, 'memory', 'memories')].filter((l): l is string => !!l);
}

/** A past visit's card opens its memories only when there are some and both ends of the stay are known. */
export const opensMemories = (v: Pick<PastVisit, 'arrive' | 'leave' | 'memories'>): boolean => v.memories > 0 && !!v.arrive && !!v.leave;

export const olderTitle = (n: number) => `${n} older ${n === 1 ? 'visit' : 'visits'}`;
