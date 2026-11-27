// Pure time helpers: partner local time, sleep window, countdown, widget timeline (ADR-004, doc 02 §7.1).
import { skyPhase, skyAsset } from './delight/sky';
import { planeProgress, planeStep } from './delight/plane';

export const TIMELINE_STEP_MIN = 15;
export const TIMELINE_ENTRIES = 96; // 24 h at 15 min

export type WidgetProps = {
  partnerName: string;
  vibe: string | null;
  vibeLabel: string;
  note: string | null;
  partnerTime: string; // "21:45" (24h, partner's local time)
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
  todayTaps?: number; // partner's hearts to me today
};

/** Optional per-entry recomputation inputs for the delight layer. */
export type TimelineExtras = {
  sky?: { lat: number; lon: number; condition: string | null };
  plane?: { startedAt: Date | string | null; visitAt: Date | string | null };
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

export function formatPartnerTime(now: Date, tz: string): string {
  const mins = localMinutes(now, tz);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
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

/** Whole days until `nextVisitAt` (ceil, so "0" means today/passed). null if no visit. */
export function countdownDays(now: Date, nextVisitAt: Date | null): number | null {
  if (!nextVisitAt) return null;
  const ms = nextVisitAt.getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.ceil(ms / 86_400_000);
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
        partnerTime: formatPartnerTime(date, partnerTz),
        isSleeping: isInSleepWindow(date, partnerTz, sleepStart, sleepEnd),
        countdownDays: countdownDays(date, nextVisitAt),
        // "last updated" stamp only when data is older than 2 h (doc 02 §2.2)
        stale: date.getTime() - props.updatedAtMs > 2 * 3_600_000,
      },
    });
  }
  return out;
}
