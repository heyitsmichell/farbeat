// Human invite-expiry copy (QA-C35/D10): no seconds, device locale, "tomorrow" / weekday.
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

import { formatClockMinutes } from './clockFormat';

/** `use24` undefined keeps the device locale clock; true/false forces 24h/12h. */
export function formatExpiry(iso: string, now: Date = new Date(), locale?: string, use24?: boolean): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = use24 === undefined ? d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }) : formatClockMinutes(d.getHours() * 60 + d.getMinutes(), use24);
  const days = Math.round((startOfDay(d) - startOfDay(now)) / 86_400_000);
  const day = days <= 0 ? 'today' : days === 1 ? 'tomorrow' : d.toLocaleDateString(locale, { weekday: 'long' });
  return `until ${day}, ${time}`;
}
export const expiryLine = (iso: string, now?: Date, locale?: string, use24?: boolean) => `Works for 24 hours · ${formatExpiry(iso, now, locale, use24)}`;

/** R7-03 waiting screen: what About you already saved, shown as ticks (reassurance only; unpaired accounts stay in onboarding). */
export function readyRows(p: { display_name: string | null; timezone: string | null; sleep_start: string | null; sleep_end: string | null } | null | undefined,
  use24: boolean, place: (tz: string) => string, parse: (t: string) => number): { label: string; value: string }[] {
  if (!p) return [];
  const rows: { label: string; value: string }[] = [];
  if (p.display_name?.trim()) rows.push({ label: 'Your name', value: p.display_name.trim() });
  if (p.sleep_start && p.sleep_end) rows.push({ label: 'Your sleep times', value: `${formatClockMinutes(parse(p.sleep_start), use24)} to ${formatClockMinutes(parse(p.sleep_end), use24)}` });
  if (p.timezone) rows.push({ label: 'Your time zone', value: place(p.timezone) || p.timezone });
  return rows;
}
