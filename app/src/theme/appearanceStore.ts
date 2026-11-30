// Local-only appearance prefs (per device, MMKV): which look, and "Calmer at night".
import { useSyncExternalStore } from 'react';
import { prefs } from '../lib/mmkv';
import { isLookPref, type LookPref } from './look';

const LOOK_KEY = 'appearance-look';
const CALM_KEY = 'appearance-calm';
const WIDGET_KEY = 'appearance-widget-theme';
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
export const useWidgetThemePref = () => useSyncExternalStore(subscribe, getWidgetThemePref);
export const useLookPref = () => useSyncExternalStore(subscribe, getLookPref);
export const useCalmPref = () => useSyncExternalStore(subscribe, getCalmPref);

/** Sign-out: forget this device look prefs (back to defaults) and tell subscribers. */
export function clearAppearanceLocal() {
  try { prefs.remove(LOOK_KEY); prefs.remove(CALM_KEY); prefs.remove(WIDGET_KEY); } catch { /* storage unavailable */ }
  emit();
}
