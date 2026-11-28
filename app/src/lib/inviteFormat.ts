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
