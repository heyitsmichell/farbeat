// 12/24-hour clock setting: "Phone setting" (default), "12-hour" or "24-hour". One place formats every clock in the app.
import { useSyncExternalStore } from 'react';
import type { prefs as KvType } from './mmkv';
import { localMinutes } from './time';

export type ClockPref = 'phone' | '12h' | '24h';
const KEY = 'clock.format';
// Loaded lazily so the pure formatters can be imported where the native MMKV module is not available (Jest).
const kv = (): typeof KvType => require('./mmkv').prefs;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function getClockPref(): ClockPref {
  try { const v = kv().getString(KEY); return v === '12h' || v === '24h' ? v : 'phone'; } catch { return 'phone'; }
}
export function setClockPref(v: ClockPref) {
  try { kv().set(KEY, v); } catch { /* storage unavailable */ }
  emit();
}
export const useClockPref = (): ClockPref => useSyncExternalStore(subscribe, getClockPref, getClockPref);

/** Does the phone use a 24-hour clock? expo-localization first, then Intl (also what Jest sees). */
export function phoneUses24h(): boolean {
  try {
    // Check the native side first: requiring expo-localization on a build without it throws at module
    // load, which dev reports as an uncaught error and an OTA to an older binary would hit too.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { requireOptionalNativeModule } = require('expo-modules-core');
    if (requireOptionalNativeModule('ExpoLocalization')) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const v = require('expo-localization').getCalendars()[0]?.uses24hourClock;
      if (typeof v === 'boolean') return v;
    }
  } catch { /* native module unavailable */ }
  try {
    const hc = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle;
    return hc === 'h23' || hc === 'h24';
  } catch { return false; }
}

export const uses24h = (pref: ClockPref, phone24: boolean): boolean => (pref === 'phone' ? phone24 : pref === '24h');

/** 24h "07:30" / "16:04"; 12h "7:30 am" / "4:04 pm". */
export function formatClockMinutes(mins: number, use24: boolean): string {
  const h = Math.floor(mins / 60) % 24; const m = mins % 60;
  const mm = String(m).padStart(2, '0');
  return use24 ? `${String(h).padStart(2, '0')}:${mm}` : `${h % 12 || 12}:${mm} ${h < 12 ? 'am' : 'pm'}`;
}

export const formatClockAt = (date: Date, tz: string, use24: boolean): string => formatClockMinutes(localMinutes(date, tz), use24);

/** The resolved 24-hour choice (pref + phone). Re-reads the phone setting on each render. */
export function useUses24h(): boolean {
  const pref = useClockPref();
  return uses24h(pref, phoneUses24h());
}
