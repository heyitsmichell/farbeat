// "Welcome back" screen plumbing: pending flag store + summary fetch. Decision logic is pure in installState.ts.
import { useSyncExternalStore } from 'react';
import { prefs } from './mmkv';
import { supabase } from './supabase';
import { SIGNED_IN_ONCE_KEY } from './installState';

let pending = false;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useWelcomePending = () => useSyncExternalStore(subscribe, () => pending);
export function setWelcomePending(v: boolean) { if (pending !== v) { pending = v; subs.forEach((f) => f()); } }

export function hasSignedInOnce(): boolean {
  try { return prefs.getBool(SIGNED_IN_ONCE_KEY) === true; } catch { return true; } // storage broken: never nag
}
export function markSignedInOnce() {
  try { prefs.set(SIGNED_IN_ONCE_KEY, true); } catch { /* best effort */ }
  setWelcomePending(false);
}

export type WelcomeSummary = {
  my_name: string | null; partner_name: string | null; days: number; pro: boolean;
  letters: number; doodles: number; voices: number; prefs_restored: boolean;
};
export async function fetchWelcomeSummary(): Promise<WelcomeSummary | null> {
  const { data, error } = await supabase.rpc('get_welcome_back');
  if (error) throw error;
  return (data as WelcomeSummary | null) ?? null;
}

export { keptLine } from './installState';
