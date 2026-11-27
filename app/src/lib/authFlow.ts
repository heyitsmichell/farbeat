// Tiny stores for onboarding flow state: seen_welcome (MMKV) and "start a new space" acknowledgement (memory, this launch).
import { useSyncExternalStore } from 'react';
import { prefs } from './mmkv';

export const SEEN_WELCOME_KEY = 'seen_welcome';
export function hasSeenWelcome(): boolean {
  try { return prefs.getBool(SEEN_WELCOME_KEY) === true; } catch { return false; }
}
export function markSeenWelcome() {
  try { prefs.set(SEEN_WELCOME_KEY, true); } catch { /* best effort */ }
}

let acked = false;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useNewSpaceAck = () => useSyncExternalStore(subscribe, () => acked);
export function setNewSpaceAck(v: boolean) { if (acked !== v) { acked = v; subs.forEach((f) => f()); } }
