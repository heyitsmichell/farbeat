// Pure prefs-sync logic (no storage, no network). Shape mirrors public.set_my_prefs on the server (docs/CONTRACTS.md).
import { isLookPref, type LookPref } from '../theme/look';

export const NOTIFY_CATEGORIES = ['hearts', 'prompt', 'voice', 'doodles', 'videos', 'call', 'visit', 'rituals', 'games', 'digest'] as const;
export type NotifyCategory = (typeof NOTIFY_CATEGORIES)[number];
export type NotifyPrefs = Partial<Record<NotifyCategory, boolean>>;
export type Prefs = { look?: LookPref; calm?: boolean; bedtime_look?: boolean; digest_seen_at?: string; tips_dismissed?: string[]; follow_tz?: boolean; notify?: NotifyPrefs; urgent_breaks_quiet?: boolean; hide_game_tally?: boolean };
export const PREF_KEYS = ['look', 'calm', 'bedtime_look', 'follow_tz', 'digest_seen_at', 'tips_dismissed', 'notify', 'urgent_breaks_quiet', 'hide_game_tally'] as const;

/** Every category is on until the user turns it off. */
export const notifyOn = (n: NotifyPrefs | undefined, c: NotifyCategory) => n?.[c] !== false;
/** Urgent pushes break through quiet hours unless turned off. */
export const urgentBreaksQuiet = (v: boolean | undefined) => v !== false;

/** Keep only the known categories with boolean values. */
export function sanitizeNotify(raw: unknown): NotifyPrefs {
  const out: NotifyPrefs = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  for (const c of NOTIFY_CATEGORIES) if (typeof r[c] === 'boolean') out[c] = r[c] as boolean;
  return out;
}
export const MAX_TIPS = 20;

/** Drop unknown keys and invalid values (same rules as the server). */
export function sanitizePrefs(raw: unknown): Prefs {
  const out: Prefs = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  if (isLookPref(r.look)) out.look = r.look;
  if (typeof r.calm === 'boolean') out.calm = r.calm;
  if (typeof r.bedtime_look === 'boolean') out.bedtime_look = r.bedtime_look;
  if (typeof r.digest_seen_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.digest_seen_at)) out.digest_seen_at = r.digest_seen_at;
  if (typeof r.follow_tz === 'boolean') out.follow_tz = r.follow_tz; // synced: server allow-list since migration 0014
  if (typeof r.urgent_breaks_quiet === 'boolean') out.urgent_breaks_quiet = r.urgent_breaks_quiet;
  if (typeof r.hide_game_tally === 'boolean') out.hide_game_tally = r.hide_game_tally;
  if (r.notify && typeof r.notify === 'object' && !Array.isArray(r.notify)) {
    const n = sanitizeNotify(r.notify);
    if (Object.keys(n).length) out.notify = n;
  }
  if (Array.isArray(r.tips_dismissed)) {
    out.tips_dismissed = r.tips_dismissed.filter((t): t is string => typeof t === 'string' && t.length >= 1 && t.length <= 40).slice(0, MAX_TIPS);
  }
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Reconcile this device (MMKV cache) with the server on sign-in.
 * - only on the server -> apply locally (the reinstall case)
 * - only local -> push up (first sync after this feature shipped)
 * - both, different -> server wins, except digest_seen_at (later day wins) and tips_dismissed (union)
 */
export function planHydrate(local: Prefs, remote: Prefs): { applyLocal: Prefs; pushRemote: Prefs } {
  const applyLocal: Record<string, unknown> = {};
  const pushRemote: Record<string, unknown> = {};
  for (const k of PREF_KEYS) {
    const l = local[k];
    const r = remote[k];
    if (l === undefined && r === undefined) continue;
    if (r === undefined) { pushRemote[k] = l; continue; }
    if (l === undefined) { applyLocal[k] = r; continue; }
    if (same(l, r)) continue;
    if (k === 'digest_seen_at') {
      if ((l as string) > (r as string)) pushRemote[k] = l; else applyLocal[k] = r;
    } else if (k === 'tips_dismissed') {
      const u = Array.from(new Set([...(r as string[]), ...(l as string[])])).slice(0, MAX_TIPS);
      if (!same(u, r)) pushRemote[k] = u;
      if (!same(u, l)) applyLocal[k] = u;
    } else if (k === 'notify') {
      // per category: server wins on conflict; categories only on this device are pushed up
      const lN = l as NotifyPrefs, rN = r as NotifyPrefs;
      const up: NotifyPrefs = {}; const down: NotifyPrefs = {};
      for (const c of NOTIFY_CATEGORIES) {
        if (lN[c] === undefined && rN[c] === undefined) continue;
        if (rN[c] === undefined) up[c] = lN[c]; else if (lN[c] !== rN[c]) down[c] = rN[c];
      }
      if (Object.keys(up).length) pushRemote[k] = up;
      if (Object.keys(down).length) applyLocal[k] = down;
    } else applyLocal[k] = r;
  }
  return { applyLocal: applyLocal as Prefs, pushRemote: pushRemote as Prefs };
}

/** Later patch wins per key (used when queueing debounced saves). */
export const mergePatch = (a: Prefs, b: Prefs): Prefs => {
  const m: Prefs = { ...a, ...b };
  if (a.notify && b.notify) m.notify = { ...a.notify, ...b.notify }; // category toggles merge, they do not replace
  return m;
};
export const isEmptyPatch = (p: Prefs) => Object.keys(p).length === 0;

export type Timer = { set: (fn: () => void, ms: number) => unknown; clear: (h: unknown) => void };
const realTimer: Timer = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/** Debounced saver: coalesces patches, and puts a failed batch back (newer values win) so the next save retries it. */
export function createDebouncedSaver(save: (p: Prefs) => Promise<void>, ms = 1500, timer: Timer = realTimer) {
  let pending: Prefs = {};
  let handle: unknown = null;
  let inflight: Promise<void> | null = null;
  const run = async () => {
    handle = null;
    if (inflight) await inflight;
    const batch = pending;
    pending = {};
    if (isEmptyPatch(batch)) return;
    inflight = save(batch)
      .catch(() => { pending = mergePatch(batch, pending); })
      .finally(() => { inflight = null; });
    await inflight;
  };
  return {
    queue(p: Prefs) {
      pending = mergePatch(pending, p);
      if (handle != null) timer.clear(handle);
      handle = timer.set(() => { void run(); }, ms);
    },
    /** Save now (app going to background). */
    async flush() {
      if (handle != null) timer.clear(handle);
      await run();
    },
    pending: () => pending,
  };
}

/** Settings > Notifications rows, in screen order. `who` is the partner's name (or "they"). */
export function notifyRows(who: string): { key: NotifyCategory; label: string; hint: string }[] {
  return [
    { key: 'hearts', label: 'Hearts and touches', hint: `Taps, hugs, heartbeats and goodnights from ${who}.` },
    { key: 'prompt', label: 'Daily prompt', hint: `Today’s question, and when ${who} answers.` },
    { key: 'voice', label: 'Morning voice', hint: 'A voice note waiting for you.' },
    { key: 'doodles', label: 'Doodles and photos', hint: `New doodles and photos from ${who}.` },
    { key: 'videos', label: 'Little videos', hint: who === 'they' ? 'When they send one.' : `When ${who} sends one.` },
    { key: 'call', label: 'Good time to call', hint: `When ${who} is free, or ready to call.` },
    { key: 'visit', label: 'Visits', hint: 'Plans, countdown and visit day.' },
    { key: 'rituals', label: 'Together moments', hint: 'Same-time rituals, watching together and sleeping together.' },
    { key: 'games', label: 'Games', hint: 'Your turn, finished games and forfeits.' },
    { key: 'digest', label: 'Digest and milestones', hint: 'A quiet recap when you wake, plus milestones.' },
  ];
}
