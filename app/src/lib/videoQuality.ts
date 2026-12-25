// "High quality video" (Farbeat Pro): 1080p for the videos this phone sends. Off at first, kept on this phone only.
import { useSyncExternalStore } from 'react';
import { prefs } from './mmkv';
import { useVideoState } from './videoSend';

const KEY = 'video-high-quality';
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const emit = () => subs.forEach((f) => f());

export function getHighQualityPref(): boolean {
  try { return prefs.getBool(KEY) ?? false; } catch { return false; }
}
export function setHighQualityPref(v: boolean) {
  try { prefs.set(KEY, v); } catch { /* storage unavailable: stays off */ }
  emit();
}
/** Sign-out: back to off for the next person on this phone. */
export function clearHighQualityLocal() {
  try { prefs.remove(KEY); } catch { /* storage unavailable */ }
  emit();
}
export const useHighQualityPref = () => useSyncExternalStore(subscribe, getHighQualityPref);
/** The switch only counts while the couple has Pro. */
export function useHighQuality(): boolean {
  const on = useHighQualityPref();
  return useVideoState().data?.premium === true && on;
}
