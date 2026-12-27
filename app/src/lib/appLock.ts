// App lock: local-only (per device). Locks on cold start and when the app returns after the chosen time away.
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Keyboard, Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { t } from '../i18n';
import { getHidePreviews, getLockEnabled, getRequireAfter, setLockEnabled, type RequireAfter } from '../theme/appearanceStore';
import { releaseHeld } from './lockGateQueue';
import { holdSheets, whenSheetsGone } from './sheetMotion';

export const REQUIRE_AFTER_MS: Record<RequireAfter, number> = { immediate: 0, '1m': 60_000, '5m': 300_000, '1h': 3_600_000 };

/** Pure: should the app lock on return? `leftAt` is when it went to the background (null = never left). */
export function shouldLock(enabled: boolean, after: RequireAfter, leftAt: number | null, now: number): boolean {
  if (!enabled || leftAt == null) return false;
  // A clock set back (R2-C-04) says nothing about the time away, so it locks.
  return now < leftAt || now - leftAt >= REQUIRE_AFTER_MS[after];
}

let locked = getLockEnabled(); // cold start
let leftAt: number | null = null;
let authenticating = false; // the system prompt can bounce AppState; ignore that
/** Android needs the lock's Modal to be gone before a page changes under it (QA-P1-179). */
export const AFTER_UNLOCK_MS = Platform.OS === 'android' ? 350 : 50;
let up = locked; // locked, or the lock is still going away
let downTimer: ReturnType<typeof setTimeout> | undefined;
if (locked) holdSheets(true);
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const isLocked = () => locked;
export const useIsLocked = () => useSyncExternalStore(subscribe, isLocked);
/** Nothing may open or change pages while this is true. */
export const isLockUp = () => up;
export const useLockUp = () => useSyncExternalStore(subscribe, isLockUp);
/** Locked, or about to be: a link can arrive before the 'active' event does. */
export const isLockedNow = (now: number = Date.now()) => up || shouldLock(getLockEnabled(), getRequireAfter(), leftAt, now);

function setLocked(v: boolean) {
  if (locked === v) return;
  locked = v;
  clearTimeout(downTimer);
  if (v) {
    up = true;
    Keyboard.dismiss();
    holdSheets(true); // no new sheet may come up over the lock
    // Android sheets are windows of their own: close the open ones. iOS draws the lock above them.
    if (Platform.OS === 'android') void whenSheetsGone();
  } else {
    downTimer = setTimeout(() => { up = false; holdSheets(false); emit(); releaseHeld(); }, AFTER_UNLOCK_MS);
  }
  emit();
}

export function handleAppState(state: string, now: number = Date.now()) {
  if (authenticating) return;
  if (state === 'background') { if (leftAt == null) leftAt = now; return; }
  if (state === 'active') {
    if (shouldLock(getLockEnabled(), getRequireAfter(), leftAt, now)) setLocked(true);
    leftAt = null;
    if (!up) releaseHeld(); // held on the way in, and no lock after all
  }
}

/** Mount once: tracks background time and locks on return. */
export function useAppLockWatcher() {
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => handleAppState(s));
    return () => sub.remove();
  }, []);
}

/** Cover for the app switcher snapshot (iOS). Android FLAG_SECURE is skipped: no maintained Expo API installed. */
export function useShouldCover(): boolean {
  const enabled = useSyncExternalStore(subscribe, getLockEnabled);
  const hide = useSyncExternalStore(subscribe, getHidePreviews);
  const inactive = useSyncExternalStore(
    (f) => { const s = AppState.addEventListener('change', f); return () => s.remove(); },
    () => AppState.currentState !== 'active',
  );
  return Platform.OS === 'ios' && enabled && hide && inactive;
}

async function run(promptMessage: string): Promise<boolean> {
  authenticating = true;
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage,
      fallbackLabel: t('lock.usePasscode'),
      disableDeviceFallback: false,
    });
    return r.success;
  } catch { return false; } finally {
    setTimeout(() => { authenticating = false; }, 400);
  }
}

/** Unlock the screen. Resolves true when unlocked. */
export async function authenticate(): Promise<boolean> {
  const ok = await run(t('lock.prompt'));
  if (ok) { leftAt = null; setLocked(false); }
  return ok;
}

export async function canUseLock(): Promise<boolean> {
  try { return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync()); } catch { return false; }
}

export type ToggleResult = { ok: true } | { ok: false; reason: 'not-enrolled' | 'failed' };

/** Turn the lock on or off. Either direction needs one successful authentication. */
export async function setLockWithAuth(on: boolean): Promise<ToggleResult> {
  if (on && !(await canUseLock())) return { ok: false, reason: 'not-enrolled' };
  const ok = await run(t(on ? 'settings.appLock.enablePrompt' : 'settings.appLock.disablePrompt'));
  if (!ok) return { ok: false, reason: 'failed' };
  setLockEnabled(on);
  if (!on) setLocked(false);
  return { ok: true };
}

export type Method = 'faceId' | 'touchId' | 'fingerprint' | 'face' | 'generic';
export async function biometryMethod(): Promise<Method> {
  try {
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    const T = LocalAuthentication.AuthenticationType;
    if (Platform.OS === 'ios') {
      if (types.includes(T.FACIAL_RECOGNITION)) return 'faceId';
      if (types.includes(T.FINGERPRINT)) return 'touchId';
      return 'generic';
    }
    if (types.includes(T.FINGERPRINT)) return 'fingerprint';
    if (types.includes(T.FACIAL_RECOGNITION)) return 'face';
  } catch { /* fall through */ }
  return 'generic';
}

/** Test helper. */
export function __reset(initialLocked = false) {
  clearTimeout(downTimer);
  locked = initialLocked; up = initialLocked; leftAt = null; authenticating = false;
  holdSheets(initialLocked);
}
