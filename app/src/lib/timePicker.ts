// Pure logic for the sleep time picker (QA-O38). Times are minutes since midnight (0..1439).
const DAY = 1440;
const norm = (m: number) => ((m % DAY) + DAY) % DAY;

export type Meridiem = 'am' | 'pm';
export type TimeParts = { hour: number; minute: number; meridiem: Meridiem | null };

/** Display parts: 24h gives hour 0..23; 12h gives hour 1..12 plus am/pm. */
export function toParts(mins: number, use24: boolean): TimeParts {
  const m = norm(mins); const h = Math.floor(m / 60); const minute = m % 60;
  if (use24) return { hour: h, minute, meridiem: null };
  return { hour: h % 12 || 12, minute, meridiem: h < 12 ? 'am' : 'pm' };
}

/** Step the hour by one. 24h wraps 23 -> 00; 12h wraps 12 -> 1 within the same am/pm half. */
export function stepHour(mins: number, dir: 1 | -1, use24: boolean): number {
  const m = norm(mins); const h = Math.floor(m / 60); const minute = m % 60;
  if (use24) return ((h + dir + 24) % 24) * 60 + minute;
  const half = h < 12 ? 0 : 12;
  return ((((h % 12) + dir + 12) % 12) + half) * 60 + minute;
}

/** Step the minute by 5, wrapping through the hour boundary (23:55 + 5 -> 00:00). */
export function stepMinute(mins: number, dir: 1 | -1): number {
  const m = norm(mins);
  const snapped = dir === 1 ? Math.floor(m / 5) * 5 + 5 : Math.ceil(m / 5) * 5 - 5;
  return norm(snapped);
}

/** Switch am/pm keeping the displayed hour and minute (12 am = 00:xx, 12 pm = 12:xx). */
export function setMeridiem(mins: number, mer: Meridiem): number {
  const m = norm(mins); const h = Math.floor(m / 60);
  return ((h % 12) + (mer === 'pm' ? 12 : 0)) * 60 + (m % 60);
}

export const toHHMM = (mins: number): string => {
  const m = norm(mins);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
