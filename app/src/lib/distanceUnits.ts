// Kilometres or miles: "Phone setting" (default), "km" or "mi", on this phone only. One place formats every distance.
import { useSyncExternalStore } from 'react';
import type { prefs as KvType } from './mmkv';
import type { TFn } from '../i18n/types';

export type DistancePref = 'phone' | 'km' | 'mi';
export type DistanceUnit = 'km' | 'mi';
export const MI_PER_KM = 0.621371;
const KEY = 'distance.unit';
// Loaded lazily so the pure formatters can be imported where the native MMKV module is not available (Jest).
const kv = (): typeof KvType => require('./mmkv').prefs;
const t: TFn = (key, params) => (require('../i18n') as { t: TFn }).t(key, params);
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function getDistancePref(): DistancePref {
  try { const v = kv().getString(KEY); return v === 'km' || v === 'mi' ? v : 'phone'; } catch { return 'phone'; }
}
export function setDistancePref(v: DistancePref) {
  try { kv().set(KEY, v); } catch { /* storage unavailable */ }
  emit();
}
export const useDistancePref = (): DistancePref => useSyncExternalStore(subscribe, getDistancePref, getDistancePref);

/** Does the phone's region use miles (US and UK)? Kilometres when unknown. */
export function phoneUsesMiles(): boolean {
  try {
    // Native side first, as in clockFormat.ts.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { requireOptionalNativeModule } = require('expo-modules-core');
    if (!requireOptionalNativeModule('ExpoLocalization')) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require('expo-localization').getLocales()[0]?.measurementSystem;
    return m === 'us' || m === 'uk';
  } catch { return false; }
}

export const unitFor = (pref: DistancePref, phoneMiles: boolean): DistanceUnit => (pref === 'phone' ? (phoneMiles ? 'mi' : 'km') : pref);

/** The resolved unit (pref + phone). Re-reads the phone setting on each render. */
export function useDistanceUnit(): DistanceUnit {
  const pref = useDistancePref();
  return unitFor(pref, phoneUsesMiles());
}

/** A whole number with its unit: "11,886 km". */
export const unitText = (n: number, unit: DistanceUnit): string => `${n.toLocaleString('en')} ${unit}`;

/** The exact distance between two cities: "11,886 km" / "7,386 mi"; "Under 10 km" / "Under 6 mi" below 10 km. */
export function distanceText(km: number, unit: DistanceUnit): string {
  if (km < 10) return t(unit === 'mi' ? 'distance.underMi' : 'distance.underKm');
  return unitText(Math.round(unit === 'mi' ? km * MI_PER_KM : km), unit);
}
