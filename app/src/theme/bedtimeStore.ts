// Tiny external store: BedtimeSync (mounted once under the providers) writes it, useTheme reads it.
import { useSyncExternalStore } from 'react';
import { prefs } from '../lib/mmkv';

const KEY = 'bedtime-look';
let active = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Dev-only: set to true to preview the bedtime look. Must be false when committed. */
export const FORCE_BEDTIME = false;

export function getBedtimePref(): boolean {
  try { return prefs.getBool(KEY) ?? true; } catch { return true; }
}
export function setBedtimePref(v: boolean) {
  try { prefs.set(KEY, v); } catch { /* storage unavailable: keep default */ }
  emit();
}
export function setBedtimeActive(v: boolean) { if (active !== v) { active = v; emit(); } }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useBedtimeActive = () => useSyncExternalStore(subscribe, () => active || FORCE_BEDTIME);
export const useBedtimePref = () => useSyncExternalStore(subscribe, getBedtimePref);

/** Sign-out: forget the bedtime-look pref (back to default on) and tell subscribers. */
export function clearBedtimeLocal() {
  try { prefs.remove(KEY); } catch { /* storage unavailable */ }
  emit();
}
