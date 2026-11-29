// Pure helpers for setting the next visit (QA-E5-iOS02). Dates are the viewer's local calendar date and time.
export type DateParts = { y: number; m: number; d: number }; // m is 1..12
export type VisitParts = DateParts & { hour: number; minute: number };

export const TITLE_MAX = 60;
export const DEFAULT_HOUR = 12;
export const MAX_YEARS_AHEAD = 2;

export const daysInMonth = (y: number, m: number): number => new Date(y, m, 0).getDate();

export function datePartsOf(d: Date): DateParts { return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }; }

/** Step one field of the date by one using real calendar arithmetic: days carry into the next or previous month,
 *  months carry the year, and the day is clamped to the target month's length when stepping months or years. */
export function stepDateField(p: DateParts, field: 'm' | 'd' | 'y', dir: 1 | -1): DateParts {
  if (field === 'd') return datePartsOf(new Date(p.y, p.m - 1, p.d + dir, 12));
  const first = new Date(p.y + (field === 'y' ? dir : 0), p.m - 1 + (field === 'm' ? dir : 0), 1, 12);
  const y = first.getFullYear(); const m = first.getMonth() + 1;
  return { y, m, d: Math.min(p.d, daysInMonth(y, m)) };
}

/** Move a date later by whole days and/or months (months clamp to the target month's length). */
export function shiftDate(p: DateParts, by: { days?: number; months?: number }): DateParts {
  const first = new Date(p.y, p.m - 1 + (by.months ?? 0), 1, 12);
  const y = first.getFullYear(); const m = first.getMonth() + 1;
  return datePartsOf(new Date(y, m - 1, Math.min(p.d, daysInMonth(y, m)) + (by.days ?? 0), 12));
}

/** ISO instant for a local date and time (uses the device timezone). */
export function buildVisitISO(p: VisitParts): string {
  return new Date(p.y, p.m - 1, p.d, p.hour, p.minute, 0, 0).toISOString();
}

/** null when fine, otherwise a warm message. Must be today or later, and within 2 years. */
export function validateVisit(p: VisitParts, now: Date): string | null {
  const day = new Date(p.y, p.m - 1, p.d, 0, 0, 0, 0);
  if (day.getMonth() !== p.m - 1) return 'That date doesn’t exist. Try another day.';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (day < today) return 'Pick today or a day still to come.';
  const limit = new Date(now.getFullYear() + MAX_YEARS_AHEAD, now.getMonth(), now.getDate());
  if (day > limit) return 'That’s more than two years away. Pick a closer day.';
  return null;
}

/** Trimmed title (collapsed spaces, max 60 chars); empty means no title. */
export function cleanTitle(raw: string): string | null {
  const t = raw.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX).trim();
  return t ? t : null;
}
