// Pure time helpers: partner local time, sleep window, countdown, widget timeline (ADR-004, doc 02 §7.1).
import { skyPhase, skyAsset } from './delight/sky';
import { planeProgress, planeStep } from './delight/plane';
import { formatClockMinutes } from './clockFormat';

export const TIMELINE_STEP_MIN = 15;
export const TIMELINE_ENTRIES = 96; // 24 h at 15 min

export type WidgetProps = {
  /** R15-28: "8 h ahead of you", shown when the widget has nothing else for its lower half. */
  offsetLabel?: string;
  /** R15-29: low sun (day phase, elevation < 22), same rule as the Today sky card's golden hour. */
  golden?: boolean;
  partnerName: string;
  vibe: string | null;
  vibeLabel: string;
  note: string | null;
  partnerTime: string; // "21:45" or "9:45 pm" (partner's local time, in the chosen format)
  partnerTzLabel: string; // "Tokyo"
  isSleeping: boolean;
  countdownDays: number | null; // null when no visit planned
  reunionTitle: string | null;
  updatedAtMs: number;
  stale: boolean; // shown only when data older than 2 h
  // v1.1 delight layer (all optional so older callers/tests keep working)
  skyPhase?: 'dawn' | 'day' | 'dusk' | 'night';
  skyAsset?: string; // e.g. "sky-dusk-rain" (file stem under assets/delight/sky)
  skyCaption?: string; // "Raining in Tokyo"
  planeStep?: number; // 0..20 -> plane-NN image
  todayTaps?: number; // partner's hearts to me today (my day, R15-46)
};

/** Optional per-entry recomputation inputs for the delight layer. */
export type TimelineExtras = {
  sky?: { lat: number; lon: number; condition: string | null };
  plane?: { startedAt: Date | string | null; visitAt: Date | string | null };
  /** Clock format for the widget time; default 24h. */
  use24?: boolean;
};

/** Minutes since local midnight in `tz` for the instant `now`. */
export function localMinutes(now: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}

export function formatPartnerTime(now: Date, tz: string, use24 = true): string {
  return formatClockMinutes(localMinutes(now, tz), use24);
}

/** Parse "HH:MM" or "HH:MM:SS" to minutes since midnight. */
export function parseClock(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return (h % 24) * 60 + (m || 0);
}

/** True if `nowMin` falls in [start, end), wrapping past midnight when start > end. */
export function inSleepWindowMinutes(nowMin: number, startMin: number, endMin: number): boolean {
  if (startMin === endMin) return false;
  if (startMin < endMin) return nowMin >= startMin && nowMin < endMin;
  return nowMin >= startMin || nowMin < endMin;
}

export function isInSleepWindow(now: Date, tz: string, sleepStart: string, sleepEnd: string): boolean {
  return inSleepWindowMinutes(localMinutes(now, tz), parseClock(sleepStart), parseClock(sleepEnd));
}

const dayNum = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
/** Whole calendar days (viewer's time zone) until `nextVisitAt`; 0 on the arrival day or after. null if no visit. Same logic as bedtime.daysToGo. */
export function countdownDays(now: Date, nextVisitAt: Date | null): number | null {
  if (!nextVisitAt || !Number.isFinite(nextVisitAt.getTime())) return null;
  return Math.max(0, dayNum(nextVisitAt) - dayNum(now));
}

/**
 * Precompute 96 widget timeline entries at 15 min steps starting at `now` floored to a 15 min boundary.
 * Each entry carries partner clock + countdown so iOS needs no reloads (ADR-004).
 */
export function buildWidgetTimeline(
  now: Date,
  props: WidgetProps,
  partnerTz: string,
  nextVisitAt: Date | null,
  sleepStart = '23:00',
  sleepEnd = '07:00',
  extras: TimelineExtras = {},
): { date: Date; props: WidgetProps }[] {
  const stepMs = TIMELINE_STEP_MIN * 60_000;
  const start = Math.floor(now.getTime() / stepMs) * stepMs;
  const out: { date: Date; props: WidgetProps }[] = [];
  for (let i = 0; i < TIMELINE_ENTRIES; i++) {
    const date = new Date(start + i * stepMs);
    const delight: Partial<WidgetProps> = {};
    if (extras.sky) {
      // 15 min steps always include every phase flip within one step of the exact boundary.
      const phase = skyPhase(extras.sky.lat, extras.sky.lon, date);
      delight.skyPhase = phase;
      delight.skyAsset = skyAsset(phase, extras.sky.condition);
    }
    if (extras.plane) delight.planeStep = planeStep(planeProgress(extras.plane.startedAt, extras.plane.visitAt, date));
    out.push({
      date,
      props: {
        ...props,
        ...delight,
        // Entries are 15 min apart and the clock is the quarter-hour floor, so say "about" (QA-iOS06): never claims a minute it isn't.
        partnerTime: `about ${formatPartnerTime(date, partnerTz, extras.use24 ?? true)}`,
        isSleeping: isInSleepWindow(date, partnerTz, sleepStart, sleepEnd),
        countdownDays: countdownDays(date, nextVisitAt),
        // "last updated" stamp only when data is older than 2 h (doc 02 §2.2)
        stale: date.getTime() - props.updatedAtMs > 2 * 3_600_000,
      },
    });
  }
  return out;
}
// ---- time zones: offsets, partner pill, auto-follow decision

/** UTC offset of `tz` at `now`, in minutes (east positive). Intl only; handles DST and half-hour zones. */
export function tzOffsetMinutes(now: Date, tz: string): number {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(now);
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
  return Math.round((asUtc - Math.floor(now.getTime() / 60_000) * 60_000) / 60_000);
}

function hoursText(mins: number): string {
  const h = Math.floor(mins / 60);
  const frac = ({ 0: '', 15: '¼', 30: '½', 45: '¾' } as Record<number, string>)[mins % 60];
  return frac !== undefined ? `${h}${frac}` : `${(mins / 60).toFixed(2).replace(/\.?0+$/, '')}`;
}

/** "5½ h behind you" / "7 h ahead of you" / "same time as you" (partner relative to me, live). */
export function offsetPhrase(now: Date, myTz: string, partnerTz: string): string {
  const diff = tzOffsetMinutes(now, partnerTz) - tzOffsetMinutes(now, myTz);
  if (diff === 0) return 'same time as you';
  return diff < 0 ? `${hoursText(-diff)} h behind you` : `${hoursText(diff)} h ahead of you`;
}

/** Sky-card pill text: "Lisbon · 7 h behind you". Falls back to the phrase alone when there is no city. */
export function partnerOffsetPill(now: Date, myTz: string | null | undefined, partnerTz: string | null | undefined, city: string): string | null {
  if (!myTz || !partnerTz) return null;
  try {
    const phrase = offsetPhrase(now, myTz, partnerTz);
    return city ? `${city} · ${phrase}` : phrase;
  } catch { return null; }
}

/** "GMT+11" / "GMT+5:30" / "GMT-3". */
export function gmtLabel(now: Date, tz: string): string {
  const m = tzOffsetMinutes(now, tz);
  const a = Math.abs(m);
  return `GMT${m < 0 ? '-' : '+'}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
}

/** True when `tz` is on summer time at `now` (offset above its own winter standard offset). */
export function isSummerTime(now: Date, tz: string): boolean {
  const y = now.getUTCFullYear();
  const a = tzOffsetMinutes(new Date(Date.UTC(y, 0, 1)), tz);
  const b = tzOffsetMinutes(new Date(Date.UTC(y, 6, 1)), tz);
  return a !== b && tzOffsetMinutes(now, tz) === Math.max(a, b);
}

/** "summer time, GMT+11" or "GMT+5:30". */
export function offsetDescription(now: Date, tz: string): string {
  return isSummerTime(now, tz) ? `summer time, ${gmtLabel(now, tz)}` : gmtLabel(now, tz);
}

export type TzDecision = 'none' | 'auto' | 'ask';
/** What to do when the phone zone may differ from the saved profile zone. `keptFor` is a device zone the user chose to "Keep" saved for. */
/** follow: true = follow the phone silently; false = user said keep; undefined = never asked yet (always ask first). */
export function decideTimezone(a: { device: string | null; profile: string | null | undefined; follow: boolean | undefined; keptFor?: string | null }): TzDecision {
  if (!a.device || !a.profile || a.device === a.profile) return 'none';
  if (a.follow === true) return 'auto';
  if (a.follow === undefined) return 'ask';
  return a.keptFor === a.device ? 'none' : 'ask';
}

/** "just now", "2 min ago", "3 h ago", "2 d ago". */
export function agoLabel(iso: string, now: Date): string {
  const m = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}

/** Coarse day part for the Android widget: it has no timeline, so a minute-precise clock would go stale and mislead. */
export function dayPartLabel(now: Date, tz: string): string {
  const h = Math.floor(localMinutes(now, tz) / 60);
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}
