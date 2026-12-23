// Text for wall-clock values. Built by hand so it reads the same on Hermes, iOS and Jest.
import { formatClockMinutes } from '../../lib/clockFormat';
import type { DateParts, HomeTime, VisitParts } from '../../lib/visitLogic';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Thu, Dec 24", with the year once it is far enough off to be unclear. */
export function dayText(p: DateParts, now: Date = new Date()): string {
  const utc = Date.UTC(p.y, p.m - 1, p.d);
  const base = `${DAYS[new Date(utc).getUTCDay()]}, ${MONTHS[p.m - 1]} ${p.d}`;
  return Math.abs(utc - now.getTime()) > 300 * 86_400_000 ? `${base} ${p.y}` : base;
}

export const timeText = (p: VisitParts, use24: boolean): string => formatClockMinutes(p.hour * 60 + p.minute, use24);

/** "10:40 am in Lisbon", adding the date when it is a different day there. */
export function homeText(h: HomeTime, use24: boolean, names: { myCity: string; theirCity: string }): string {
  const day = h.otherDay ? `, ${MONTHS[h.parts.m - 1]} ${h.parts.d}` : '';
  const city = h.who === 'me' ? names.myCity : names.theirCity;
  // "You" is the stand-in when my time zone names no city.
  return `${timeText(h.parts, use24)}${day} ${city === 'You' ? 'your time' : `in ${city}`}`;
}
