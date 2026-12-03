// Local-only appearance prefs (per device, MMKV): which look, and "Calmer at night".
import { useSyncExternalStore } from 'react';
import { prefs } from '../lib/mmkv';
import { isLookPref, type LookPref } from './look';

const LOOK_KEY = 'appearance-look';
const CALM_KEY = 'appearance-calm';
const WIDGET_KEY = 'appearance-widget-theme';
const LANG_KEY = 'appearance-language';
export type LanguagePref = 'system' | 'en';
const isLangPref = (v: unknown): v is LanguagePref => v === 'system' || v === 'en';
export type WidgetTheme = 'sky' | 'system' | 'light';
export const isWidgetTheme = (v: unknown): v is WidgetTheme => v === 'sky' || v === 'system' || v === 'light';
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function getLookPref(): LookPref {
  try { const v = prefs.getString(LOOK_KEY); return isLookPref(v) ? v : 'system'; } catch { return 'system'; }
}
export function setLookPref(v: LookPref) {
  try { prefs.set(LOOK_KEY, v); } catch { /* storage unavailable */ }
  emit();
}
export function getCalmPref(): boolean {
  try { return prefs.getBool(CALM_KEY) ?? true; } catch { return true; }
}
export function setCalmPref(v: boolean) {
  try { prefs.set(CALM_KEY, v); } catch { /* storage unavailable */ }
  emit();
}
export function getWidgetThemePref(): WidgetTheme {
  try { const v = prefs.getString(WIDGET_KEY); return isWidgetTheme(v) ? v : 'sky'; } catch { return 'sky'; }
}
export function setWidgetThemePref(v: WidgetTheme) {
  try { prefs.set(WIDGET_KEY, v); } catch { /* storage unavailable */ }
  emit();
}
export function getLanguagePref(): LanguagePref {
  try { const v = prefs.getString(LANG_KEY); return isLangPref(v) ? v : 'system'; } catch { return 'system'; }
}
export function setLanguagePref(v: LanguagePref) {
  try { prefs.set(LANG_KEY, v); } catch { /* storage unavailable */ }
  emit();
}
/** The i18n layer listens here to switch language when the pref changes. */
export const onLanguagePrefChange = subscribe;
export const useLanguagePref = () => useSyncExternalStore(subscribe, getLanguagePref);
export const useWidgetThemePref = () => useSyncExternalStore(subscribe, getWidgetThemePref);
export const useLookPref = () => useSyncExternalStore(subscribe, getLookPref);
export const useCalmPref = () => useSyncExternalStore(subscribe, getCalmPref);

// App lock prefs (per device, never synced).
export type RequireAfter = 'immediate' | '1m' | '5m' | '1h';
export const REQUIRE_AFTER: RequireAfter[] = ['immediate', '1m', '5m', '1h'];
const isRequireAfter = (v: unknown): v is RequireAfter => REQUIRE_AFTER.includes(v as RequireAfter);
const LOCK_KEY = 'applock-enabled';
const LOCK_AFTER_KEY = 'applock-after';
const LOCK_HIDE_KEY = 'applock-hide-previews';
export function getLockEnabled(): boolean { try { return prefs.getBool(LOCK_KEY) ?? false; } catch { return false; } }
export function setLockEnabled(v: boolean) { try { prefs.set(LOCK_KEY, v); } catch { /* storage unavailable */ } emit(); }
export function getRequireAfter(): RequireAfter { try { const v = prefs.getString(LOCK_AFTER_KEY); return isRequireAfter(v) ? v : 'immediate'; } catch { return 'immediate'; } }
export function setRequireAfter(v: RequireAfter) { try { prefs.set(LOCK_AFTER_KEY, v); } catch { /* storage unavailable */ } emit(); }
export function getHidePreviews(): boolean { try { return prefs.getBool(LOCK_HIDE_KEY) ?? true; } catch { return true; } }
export function setHidePreviews(v: boolean) { try { prefs.set(LOCK_HIDE_KEY, v); } catch { /* storage unavailable */ } emit(); }
export const useLockEnabled = () => useSyncExternalStore(subscribe, getLockEnabled);
export const useRequireAfter = () => useSyncExternalStore(subscribe, getRequireAfter);
export const useHidePreviews = () => useSyncExternalStore(subscribe, getHidePreviews);

/** Sign-out: forget this device look prefs (back to defaults) and tell subscribers. */
export function clearAppearanceLocal() {
  try { prefs.remove(LOOK_KEY); prefs.remove(CALM_KEY); prefs.remove(WIDGET_KEY); } catch { /* storage unavailable */ }
  emit();
}
