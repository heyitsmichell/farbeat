import { useSyncExternalStore } from 'react';
import { normalizeInviteCode } from './lib/errors';

// Pure root-gate routing. Returns the route to replace to, or null to stay put.
export type GateInput = {
  loading: boolean;
  signedIn: boolean;
  profileReady: boolean; // own profile fetched successfully (an error must not force setup)
  needsProfile: boolean;
  coupleReady: boolean; // couple query settled
  coupleActive: boolean;
  segments: string[];
  welcomePending?: boolean; // first sign-in on this install for an account that already had a couple
  seenWelcome?: boolean; // this install has shown the welcome carousel / had a sign-in: signed-out users go straight to Log in
  pendingInvite?: string | null; // a code from an invite link, waiting to be joined (defaults to the stored one)
  askNewOrPaired?: boolean; // Apple hidden-email user, no couple, brand-new profile, not yet answered
  partnerLeft?: boolean; // the partner unpaired (not me), within 30 days, not yet shown on this install
  endedLoading?: boolean; // the ended-couple check is still in flight: don't send them to pair (it creates an invite) yet
};
export const ROUTES = {
  welcome: '/(onboarding)/welcome', logIn: '/(onboarding)/log-in', aboutYou: '/(onboarding)/about-you', pair: '/(onboarding)/pair',
  newOrPaired: '/(onboarding)/new-or-paired', tabs: '/(tabs)', welcomeBack: '/welcome-back', join: '/(onboarding)/join', partnerLeft: '/partner-left',
} as const;
/** Onboarding leaves that belong to the signed-out flow. */
export const AUTH_LEAVES = ['welcome', 'sign-up', 'log-in', 'email', 'code', 'forgot-password', 'new-password'];
/** Where the gate may be held for a password that still has to be set (see lib/recoveryHold). */
export const HOLD_LEAVES = ['code', 'new-password'];

export function decideRoute(g: GateInput): string | null {
  if (g.loading) return null;
  const inOnboarding = g.segments[0] === '(onboarding)';
  const leaf = g.segments[1];
  const inAuth = inOnboarding && AUTH_LEAVES.includes(leaf);
  if (!g.signedIn) return inAuth && leaf !== 'new-password' ? null : g.seenWelcome ? ROUTES.logIn : ROUTES.welcome;
  if (!g.profileReady || !g.coupleReady) return null;
  if (g.needsProfile) {
    if (g.askNewOrPaired) return inOnboarding && leaf === 'new-or-paired' ? null : ROUTES.newOrPaired;
    return inOnboarding && leaf === 'about-you' ? null : ROUTES.aboutYou;
  }
  if (g.coupleActive && g.welcomePending) return g.segments[0] === 'welcome-back' ? null : ROUTES.welcomeBack;
  if (g.coupleActive) return inOnboarding ? ROUTES.tabs : null;
  // unpaired / pending
  if (g.segments[0] === 'i') return null; // the invite link screen routes itself
  if (g.segments[0] === 'partner-left') return null; // its buttons route on
  if (g.segments[0] === 'safety') return null; // help, reporting and unblocking work without a partner
  if (g.partnerLeft) return ROUTES.partnerLeft;
  if (g.endedLoading) return null;
  const pending = g.pendingInvite === undefined ? getPendingInvite() : g.pendingInvite;
  if (pending) return inOnboarding && leaf === 'join' ? null : ROUTES.join;
  if (!inOnboarding || leaf === 'about-you' || leaf === 'new-or-paired' || inAuth) return ROUTES.pair;
  return null;
}

/**
 * Show the "We couldn't reach Farbeat" gate? Only when signed in with no couple data and the lookup failed.
 * R15-51: TanStack v5 puts a failed query with no data back to 'pending' while it refetches, so isError drops
 * for the retry and the tabs flashed. Once failed, the gate stays up (hadError) until couple data arrives.
 */
export function showCoupleError(g: { signedIn: boolean; hasData: boolean; isError: boolean; hadError: boolean }): boolean {
  return g.signedIn && !g.hasData && (g.isError || g.hadError);
}

/** Routes a remembered link must never bring back: onboarding, invite links, partner-left, welcome-back. */
const NO_REPLAY = ['(onboarding)', 'i', 'partner-left', 'welcome-back'];
export type WantedLink = { pathname: string; segments: string[]; params: Record<string, string | string[] | undefined> };
/**
 * The couple gate replaces the navigator, which drops the page a link opened. Given what was open when the gate
 * went up, returns what to push once the first couple load succeeds (Today is underneath), or null.
 */
export function linkAfterGate(wanted: WantedLink | null, g: { signedIn: boolean; coupleActive: boolean; needsProfile: boolean; welcomePending: boolean }) {
  if (!wanted || !g.signedIn || !g.coupleActive || g.needsProfile || g.welcomePending) return null;
  if (wanted.pathname === '/' || NO_REPLAY.includes(wanted.segments[0])) return null;
  return { pathname: wanted.pathname, params: wanted.params };
}

// ---- Pending invite (a code from farbeat://i/<code> that has not been joined yet) ----
export const PENDING_INVITE_KEY = 'pending_invite';
// MMKV is loaded lazily so the pure routing above stays importable (and testable) without the native module.
const kv = () => (require('./lib/mmkv') as typeof import('./lib/mmkv')).prefs;
let pendingMem: string | null | undefined; // undefined = not read from MMKV yet
const pendingSubs = new Set<() => void>();
export function getPendingInvite(): string | null {
  if (pendingMem === undefined) {
    try { const v = normalizeInviteCode(kv().getString(PENDING_INVITE_KEY) ?? ''); pendingMem = v.length === 6 ? v : null; } catch { pendingMem = null; }
  }
  return pendingMem;
}
export function setPendingInvite(code: string | null) {
  const v = code ? normalizeInviteCode(code) : '';
  pendingMem = v.length === 6 ? v : null;
  try { if (pendingMem) kv().set(PENDING_INVITE_KEY, pendingMem); else kv().remove(PENDING_INVITE_KEY); } catch { /* best effort */ }
  pendingSubs.forEach((f) => f());
}
export const usePendingInvite = () => useSyncExternalStore((f) => { pendingSubs.add(f); return () => { pendingSubs.delete(f); }; }, getPendingInvite);
