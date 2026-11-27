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
