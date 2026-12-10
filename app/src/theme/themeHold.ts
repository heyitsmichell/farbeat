// R15-56: keep the signed-out look on the auth screens until the app leaves them. On Verify the saved look (e.g.
// Midnight) and the bedtime window arrive while the code screen is still showing, which flipped it dark for a moment.
// The code screen holds its current mode on Verify; the gate releases it just before it navigates into the app, so
// the look changes together with the screen. A timer releases it anyway so a hold can never stick.
import { createContext, useSyncExternalStore } from 'react';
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

/** R15-56 (iOS): the gate releases the hold as it navigates, but iOS animates the replace, so the code screen stayed on
 *  screen for the slide and re-rendered in the saved (dark) look. The code screen also freezes its own subtree from
 *  Verify until it unmounts; everything else follows the hold. */
export const ThemeFreezeContext = createContext<ThemeMode | null>(null);
/** Which forced mode useTheme uses: an explicit argument, then a frozen screen, then the global hold. */
export const pickOverride = (explicit: ThemeMode | undefined, frozen: ThemeMode | null, held: ThemeMode | null): ThemeMode | undefined =>
  explicit ?? frozen ?? held ?? undefined;
