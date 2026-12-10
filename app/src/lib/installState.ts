// Install-marker logic. MMKV lives in the app sandbox (wiped on uninstall); the iOS Keychain (SecureStore) is NOT.
// So "marker missing" on iOS can mean "fresh install with a stale Keychain session". Pure decisions here; I/O in installCheck.ts.

export const INSTALL_MARKER_KEY = 'install_marker';
export const SIGNED_IN_ONCE_KEY = 'signed_in_once';

export type InstallVerdict = 'ok' | 'fresh' | 'upgrade';

/**
 * marker present -> normal launch.
 * marker missing and MMKV has no other keys -> fresh install (or Android restore without data): wipe stale secrets.
 * marker missing but MMKV already has keys -> an existing install updating to a build that has the marker: keep the session.
 */
export function installVerdict(markerPresent: boolean, otherKeyCount: number): InstallVerdict {
  if (markerPresent) return 'ok';
  return otherKeyCount > 0 ? 'upgrade' : 'fresh';
}

/** The SecureStore keys that must not survive a reinstall: Supabase session (+ siblings) and widget device state. */
export function secretKeysToWipe(authStorageKey: string): string[] {
  return [authStorageKey, `${authStorageKey}-user`, `${authStorageKey}-code-verifier`, 'widget_device_id', 'widget_token_minted_at'];
}

/** supabase-js default storage key: `sb-<first hostname label>-auth-token`. Pinned explicitly so the wipe targets the right key. */
export function authStorageKeyFor(url: string): string {
  let host = '';
  try { host = new URL(url).hostname; } catch { host = ''; }
  return `sb-${host.split('.')[0]}-auth-token`;
}

export type WelcomeDecision = 'wait' | 'show' | 'skip';
/**
 * Welcome-back screen: once per install, after the first sign-in, only when the account already had an active couple.
 * 'skip' means: mark this install as having signed in (no screen).
 */
export function decideWelcome(i: { signedIn: boolean; signedInOnce: boolean; coupleSettled: boolean; coupleActive: boolean }): WelcomeDecision {
  if (!i.signedIn || i.signedInOnce) return 'wait'; // nothing to do
  if (!i.coupleSettled) return 'wait';
  return i.coupleActive ? 'show' : 'skip';
}

/** R15-58: the root gate routes with this instead of only the stored flag. The flag is set from an effect, so it reached
 *  the gate one render late: the gate first sent a returning user to the tabs, then to Welcome back while the tabs were
 *  still mounting (dev toast "ROUTE_NAMES_CHANGED ... not handled", and a flash of Today). Deciding in the same render
 *  goes straight to Welcome back. */
export const welcomeDue = (pendingFlag: boolean, d: WelcomeDecision): boolean => pendingFlag || d === 'show';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "3 letters, 2 doodles, 1 voice" (zero counts are left out; empty string when nothing yet). */
export function keptLine(s: { letters: number; doodles: number; voices: number }): string {
  const parts: string[] = [];
  if (s.letters) parts.push(plural(s.letters, 'letter'));
  if (s.doodles) parts.push(plural(s.doodles, 'doodle'));
  if (s.voices) parts.push(plural(s.voices, 'voice note'));
  return parts.join(', ');
}
