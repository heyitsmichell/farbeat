// Pure look resolution (tested): appearance preference x OS scheme x bedtime -> which palette to paint.
export type LookPref = 'system' | 'light' | 'dusk' | 'midnight';
export type Look = 'light' | 'dusk' | 'midnight';
export const LOOK_PREFS: LookPref[] = ['system', 'light', 'dusk', 'midnight'];

export function isLookPref(v: unknown): v is LookPref {
  return typeof v === 'string' && (LOOK_PREFS as string[]).includes(v);
}

/**
 * Forced looks (light/dusk/midnight) always win, except that the bedtime override still turns Light into Dusk.
 * 'system' follows the OS: dark -> Dusk, light -> Light (bedtime then swaps Light for Dusk).
 */
export function resolveLook(pref: LookPref, scheme: 'light' | 'dark' | null | undefined, bedtime: boolean): Look {
  if (pref === 'dusk' || pref === 'midnight') return pref;
  const base: Look = pref === 'light' ? 'light' : scheme === 'dark' ? 'dusk' : 'light';
  return base === 'light' && bedtime ? 'dusk' : base;
}
