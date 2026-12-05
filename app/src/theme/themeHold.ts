// R15-56: keep the signed-out look on the auth screens until the app leaves them. On Verify the saved look (e.g.
// Midnight) and the bedtime window arrive while the code screen is still showing, which flipped it dark for a moment.
// The code screen holds its current mode on Verify; the gate releases it just before it navigates into the app, so
// the look changes together with the screen. A timer releases it anyway so a hold can never stick.
import { useSyncExternalStore } from 'react';
import type { ThemeMode } from './tokens';

const SAFETY_MS = 15_000;
let held: ThemeMode | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function holdTheme(mode: ThemeMode) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(releaseTheme, SAFETY_MS);
  if (held !== mode) { held = mode; emit(); }
}

export function releaseTheme() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (held !== null) { held = null; emit(); }
}

export const getHeldTheme = () => held;
export const useHeldTheme = () => useSyncExternalStore(subscribe, getHeldTheme);
