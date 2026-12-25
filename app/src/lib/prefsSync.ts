// Server-backed prefs: MMKV stays the fast cache. Local change -> the store writes MMKV immediately, then this module
// debounce-saves to the server via set_my_prefs. Sign-in -> fetch from the server and hydrate MMKV/theme.
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { supabase } from './supabase';
import { prefs as kv } from './mmkv';
import { createDebouncedSaver, planHydrate, sanitizeNotify, sanitizePrefs, type NotifyPrefs, type Prefs } from './prefsLogic';
import { isLookPref } from '../theme/look';
import { setLookPref, setCalmPref, clearAppearanceLocal } from '../theme/appearanceStore';
import { clearHighQualityLocal } from './videoQuality';
import { setBedtimePref, clearBedtimeLocal } from '../theme/bedtimeStore';

const digestKey = (uid: string) => `digest.seen.${uid}`;

const saver = createDebouncedSaver(async (p) => {
  const { data: s } = await supabase.auth.getSession();
  if (!s.session) return; // signed out meanwhile: drop it
  const { error } = await supabase.rpc('set_my_prefs', { p });
  if (error) throw error;
});

// Notification prefs: MMKV is the cache, the store below makes the Settings screen react. Defaults (all on) = empty.
const NOTIFY_KEY = 'notify-prefs';
const URGENT_KEY = 'urgent-breaks-quiet';
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
let notifyCache: NotifyPrefs | null = null;
export function getNotifyPrefs(): NotifyPrefs {
  if (notifyCache) return notifyCache;
  try { const raw = kv.getString(NOTIFY_KEY); notifyCache = raw ? sanitizeNotify(JSON.parse(raw)) : {}; } catch { notifyCache = {}; }
  return notifyCache;
}
const writeNotify = (n: NotifyPrefs) => { notifyCache = n; try { kv.set(NOTIFY_KEY, JSON.stringify(n)); } catch { /* best effort */ } emit(); };
export const getUrgentBreaksQuiet = (): boolean => { try { return kv.getBool(URGENT_KEY) ?? true; } catch { return true; } };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useNotifyPrefs = () => useSyncExternalStore(subscribe, getNotifyPrefs);
export const useUrgentBreaksQuiet = () => useSyncExternalStore(subscribe, getUrgentBreaksQuiet);

/** Queue a server save for a pref the user just changed (the caller already wrote MMKV). */
export const savePrefs = (patch: Prefs) => saver.queue(patch);

/** Toggle one notification category: local first (instant, works offline), then queued for the server. */
export function setNotifyCategory(c: keyof NotifyPrefs, on: boolean) {
  writeNotify({ ...getNotifyPrefs(), [c]: on });
  saver.queue({ notify: { [c]: on } });
}
export function setUrgentBreaksQuiet(on: boolean) {
  try { kv.set(URGENT_KEY, on); } catch { /* best effort */ }
  emit();
  saver.queue({ urgent_breaks_quiet: on });
}

let appStateSub: { remove: () => void } | null = null;
/** Flush pending saves when the app leaves the foreground. Safe to call repeatedly. */
export function startPrefsFlushOnBackground() {
  if (appStateSub) return;
  appStateSub = AppState.addEventListener('change', (s) => { if (s !== 'active') void saver.flush(); });
}

function readLocal(uid: string): Prefs {
  const out: Prefs = {};
  try {
    const look = kv.getString('appearance-look');
    if (isLookPref(look)) out.look = look;
    const calm = kv.getBool('appearance-calm');
    if (calm !== undefined) out.calm = calm;
    const bed = kv.getBool('bedtime-look');
    if (bed !== undefined) out.bedtime_look = bed;
    const ftz = kv.getBool('follow_tz');
    if (ftz !== undefined) out.follow_tz = ftz;
    const nf = getNotifyPrefs();
    if (Object.keys(nf).length) out.notify = nf;
    const ubq = kv.getBool(URGENT_KEY);
    if (ubq !== undefined) out.urgent_breaks_quiet = ubq;
    const seen = kv.getString(digestKey(uid));
    if (seen) Object.assign(out, sanitizePrefs({ digest_seen_at: seen }));
  } catch { /* storage unavailable */ }
  return out;
}

/** Apply server prefs to the local stores (they emit, so the theme updates live). Never re-saves. */
function applyLocal(uid: string, p: Prefs) {
  const pend = saver.pending();
  if (p.look && pend.look === undefined) setLookPref(p.look);
  if (p.calm !== undefined && pend.calm === undefined) setCalmPref(p.calm);
  if (p.bedtime_look !== undefined && pend.bedtime_look === undefined) setBedtimePref(p.bedtime_look);
  if (p.follow_tz !== undefined && pend.follow_tz === undefined) { try { kv.set('follow_tz', p.follow_tz); } catch { /* best effort */ } }
  if (p.notify) {
    const merged = { ...getNotifyPrefs() };
    for (const [k, v] of Object.entries(p.notify) as [keyof NotifyPrefs, boolean][]) if (pend.notify?.[k] === undefined) merged[k] = v;
    writeNotify(merged);
  }
  if (p.urgent_breaks_quiet !== undefined && pend.urgent_breaks_quiet === undefined) { try { kv.set(URGENT_KEY, p.urgent_breaks_quiet); } catch { /* best effort */ } emit(); }
  if (p.digest_seen_at) { try { kv.set(digestKey(uid), p.digest_seen_at); } catch { /* best effort */ } }
}

/** Call once per sign-in (per user id). Offline or failing: leaves local prefs as they are. Resolves true when the server had prefs. */
export async function hydratePrefs(uid: string): Promise<boolean> {
  const { data, error } = await supabase.from('user_prefs').select('prefs').eq('user_id', uid).maybeSingle();
  if (error) return false;
  const remote = sanitizePrefs(data?.prefs);
  const plan = planHydrate(readLocal(uid), remote);
  applyLocal(uid, plan.applyLocal);
  if (Object.keys(plan.pushRemote).length) saver.queue(plan.pushRemote);
  return Object.keys(remote).length > 0;
}

/** Sign-out: drop this user's prefs from the device so the next account starts clean (the server copy stays). */
export function clearLocalPrefs(uid?: string | null) {
  clearAppearanceLocal();
  clearBedtimeLocal();
  clearHighQualityLocal();
  notifyCache = {};
  try { kv.remove(NOTIFY_KEY); kv.remove(URGENT_KEY); } catch { /* ignore */ }
  emit();
  if (uid) { try { kv.remove(digestKey(uid)); } catch { /* ignore */ } }
}
