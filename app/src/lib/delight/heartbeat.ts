// Heartbeat message (F2, ADR-016): platform-neutral pattern [{t_ms, dur_ms, intensity}] <=32 events, <=10 s.

export const MAX_EVENTS = 32;
export const MAX_MS = 10_000;

export type HeartbeatEvent = { t_ms: number; dur_ms: number; intensity: number };
export type RawTap = { t_ms: number; dur_ms?: number; intensity?: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Sort, rebase so the first tap is t=0, clamp fields, drop events past 10 s, cap at 32. */
export function normalizeHeartbeat(taps: RawTap[]): HeartbeatEvent[] {
  const valid = taps.filter((t) => Number.isFinite(t?.t_ms)).sort((a, b) => a.t_ms - b.t_ms);
  if (!valid.length) return [];
  const t0 = valid[0].t_ms;
  const out: HeartbeatEvent[] = [];
  for (const t of valid) {
    const at = Math.round(t.t_ms - t0);
    if (at > MAX_MS) break;
    const dur = Math.round(clamp(Number.isFinite(t.dur_ms) ? (t.dur_ms as number) : 60, 10, 500));
    const intensity = Math.round(clamp(Number.isFinite(t.intensity) ? (t.intensity as number) : 0.7, 0, 1) * 100) / 100;
    out.push({ t_ms: at, dur_ms: dur, intensity });
    if (out.length >= MAX_EVENTS) break;
  }
  return out;
}

export function patternDurationMs(p: HeartbeatEvent[]): number {
  return p.reduce((m, e) => Math.max(m, e.t_ms + e.dur_ms), 0);
}
