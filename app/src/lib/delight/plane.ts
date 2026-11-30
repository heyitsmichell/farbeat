import { formatClockAt } from '../clockFormat';
// Paper-plane countdown (F7): progress = (now - countdown_started_at) / (next_visit_at - countdown_started_at).

export const PLANE_STEPS = 20; // 21 images: 0..20 (5% each)

function ms(d: Date | string | number | null | undefined): number | null {
  if (d == null) return null;
  const v = d instanceof Date ? d.getTime() : new Date(d).getTime();
  return Number.isFinite(v) ? v : null;
}

/** Clamped 0..1. Returns 0 with no visit or an invalid span; 1 once the visit instant has passed. */
export function planeProgress(
  startedAt: Date | string | number | null | undefined,
  visitAt: Date | string | number | null | undefined,
  now: Date | number = new Date(),
): number {
  const s = ms(startedAt);
  const v = ms(visitAt);
  const n = ms(now);
  if (s == null || v == null || n == null) return 0;
  if (n >= v) return 1;
  if (v <= s) return 0;
  return Math.min(1, Math.max(0, (n - s) / (v - s)));
}

/** 0..20; floor, so step 20 means arrived. */
export function planeStep(progress: number): number {
  if (!(progress > 0)) return 0;
  return Math.min(PLANE_STEPS, Math.max(0, Math.floor(progress * PLANE_STEPS + 1e-9)));
}

export function planeAsset(step: number): string {
  return `plane-${String(Math.min(PLANE_STEPS, Math.max(0, Math.round(step)))).padStart(2, '0')}`;
}

export function etaText(now: Date, visitAt: Date | null): string {
  if (!visitAt) return '';
  const mins = Math.max(0, Math.round((visitAt.getTime() - now.getTime()) / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function visitStatus(now: Date, visitAt: Date | null): { landed: boolean; short: string; line: string } {
  if (!visitAt) return { landed: false, short: '', line: '' };
  if (now.getTime() >= visitAt.getTime()) return { landed: true, short: 'Landed', line: 'Landed. Enjoy your time together' };
  const short = etaText(now, visitAt);
  return { landed: false, short, line: `Landing in ${short}` };
}

export type VisitSurfaceProps = { etaText: string; statusText: string; landed: boolean; progress: number; landsText: string; initial: string };

/** Everything the iOS Live Activity and Android notification render, computed in JS (widget layouts are serialized). */
export function visitSurfaceProps(
  now: Date, visit: Date | null, startedAt: Date | string | number | null | undefined,
  partnerName: string, _label: string, use24: boolean,
): VisitSurfaceProps {
  const st = visitStatus(now, visit);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return {
    etaText: st.short,
    statusText: st.line,
    landed: st.landed,
    progress: planeProgress(startedAt, visit, now),
    landsText: visit && !st.landed ? `Lands ${formatClockAt(visit, tz, use24)} your time` : '',
    initial: (partnerName.trim().charAt(0) || '?').toUpperCase(),
  };
}

/** Countdown start for the Live Activity timer: couple start, else arrival minus 8 h; always before arrival. */
export function visitStartMs(startedAt: Date | string | number | null | undefined, arrivalMs: number): number {
  const s = ms(startedAt);
  const start = s == null ? arrivalMs - 8 * 3_600_000 : s;
  return start < arrivalMs ? start : arrivalMs - 8 * 3_600_000;
}
