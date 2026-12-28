// App lock: local-only (per device). Locks on cold start and when the app returns after the chosen time away.
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Keyboard, Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { getShield, setRecentsPreview } from '../../modules/fold-state';
import { t } from '../i18n';
import { getHidePreviews, getLockEnabled, getRequireAfter, setLockEnabled, useHidePreviews, useLockEnabled, useRequireAfter, type RequireAfter } from '../theme/appearanceStore';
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
let authenticating = false; // while the system prompt is open: it can bounce AppState
// iOS stays 'inactive' for a moment after Face ID succeeds: no cover until 'active' or 'background'.
let justUnlocked = false;
/** Android needs the lock's Modal to be gone before a page changes under it (QA-P1-179). */
export const AFTER_UNLOCK_MS = Platform.OS === 'android' ? 350 : 50;
let up = locked; // locked, or the lock is still going away
let downTimer: ReturnType<typeof setTimeout> | undefined;
// Android's native shield; iOS covers with its own overlay.
const shield = () => (Platform.OS === 'android' ? getShield() : null);
if (locked) { holdSheets(true); shield()?.hidePages(); } // before the lock's window opens
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const isLocked = () => locked;
export const useIsLocked = () => useSyncExternalStore(subscribe, isLocked);
function setJustUnlocked(v: boolean) {
  if (justUnlocked === v) return;
  justUnlocked = v;
  emit(); // the cover re-renders whichever AppState listener ran first
}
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
    shield()?.hidePages(); // before the lock's window opens, so the lock is never hidden
    Keyboard.dismiss();
    holdSheets(true); // no new sheet may come up over the lock
    // Android sheets are windows of their own: close the open ones. iOS draws the lock above them.
    if (Platform.OS === 'android') void whenSheetsGone();
  } else {
    shield()?.showPages(); // under the lock as it goes: no blank page after it
    downTimer = setTimeout(() => { up = false; holdSheets(false); emit(); releaseHeld(); }, AFTER_UNLOCK_MS);
  }
  emit();
}

export function handleAppState(state: string, now: number = Date.now()) {
  // Leaving straight after an unlock must still get the cover.
  if (state === 'active' || state === 'background') setJustUnlocked(false);
  // Recorded even with a prompt open: leaving is leaving (QA-P2-345).
  if (state === 'background') { if (leftAt == null) leftAt = now; return; }
  if (state === 'active') {
    // The prompt's answer decides what this was.
    if (authenticating) {
      if (!locked) shield()?.showPages(); // never leave the app blank
      return;
    }
    // Android: a link pauses and resumes the activity. Only a stopped one was left (QA-P2-341).
    if (shield()?.wasStopped() === false) leftAt = null;
    if (shouldLock(getLockEnabled(), getRequireAfter(), leftAt, now)) setLocked(true);
    leftAt = null;
    if (!locked) shield()?.showPages();
    if (!up) releaseHeld(); // held on the way in, and no lock after all
  }
}

/** Mount once: tracks background time, locks on return and keeps Android's recents preview in step. */
export function useAppLockWatcher() {
  const enabled = useLockEnabled();
  const hide = useHidePreviews();
  const after = useRequireAfter();
  useEffect(() => { shield()?.setShield(enabled, REQUIRE_AFTER_MS[after]); }, [enabled, after]);
  useEffect(() => { setRecentsPreview(!(enabled && hide)); }, [enabled, hide]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => handleAppState(s));
    return () => sub.remove();
  }, []);
}

/** Cover for the app switcher snapshot (iOS). Android turns the recents preview off instead (useAppLockWatcher). */
export function useShouldCover(): boolean {
  const enabled = useSyncExternalStore(subscribe, getLockEnabled);
  const hide = useSyncExternalStore(subscribe, getHidePreviews);
  const inactive = useSyncExternalStore(
    (f) => { const s = AppState.addEventListener('change', f); return () => s.remove(); },
    () => AppState.currentState !== 'active',
  );
  const unlocked = useSyncExternalStore(subscribe, () => justUnlocked);
  return Platform.OS === 'ios' && enabled && hide && inactive && !unlocked;
}

/** 'interrupted': the system took the question away. Android reports leaving with Home as 'cancelled'. */
export type Answer = 'ok' | 'cancelled' | 'interrupted' | 'failed';

async function run(promptMessage: string): Promise<Answer> {
  authenticating = true;
  let answer: Answer = 'failed';
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage,
      fallbackLabel: t('lock.usePasscode'),
      disableDeviceFallback: false,
    });
    if (r.success) answer = 'ok';
    else if (r.error === 'user_cancel') answer = 'cancelled';
    else if (r.error === 'system_cancel' || r.error === 'app_cancel') answer = 'interrupted';
  } catch { /* counts as failed */ }
  authenticating = false;
  if (answer === 'ok') {
    // Whatever happened up to now was the prompt (the PIN screen of older Android stops the activity).
    leftAt = null;
    shield()?.wasStopped();
    if (AppState.currentState !== 'active') setJustUnlocked(true);
    if (!locked) shield()?.showPages();
    if (!up) releaseHeld();
  } else if (AppState.currentState === 'active') {
    handleAppState('active'); // they may have left while it was open
  }
  return answer;
}

/** Unlock the screen. Resolves 'ok' when unlocked. */
export async function authenticate(): Promise<Answer> {
  const answer = await run(t('lock.prompt'));
  if (answer === 'ok') setLocked(false);
  return answer;
}

export async function canUseLock(): Promise<boolean> {
  // A PIN or passcode alone is enough: the system prompt falls back to it.
  try { return (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE; } catch { return false; }
}

export type ToggleResult = { ok: true } | { ok: false; reason: 'not-enrolled' | 'failed' };

/** Turn the lock on or off. Either direction needs one successful authentication. */
export async function setLockWithAuth(on: boolean): Promise<ToggleResult> {
  if (on && !(await canUseLock())) return { ok: false, reason: 'not-enrolled' };
  const answer = await run(t(on ? 'settings.appLock.enablePrompt' : 'settings.appLock.disablePrompt'));
  if (answer !== 'ok') return { ok: false, reason: 'failed' };
  setLockEnabled(on);
  if (!on) setLocked(false);
  return { ok: true };
}

export type Method = 'faceId' | 'touchId' | 'fingerprint' | 'face' | 'generic';
export async function biometryMethod(): Promise<Method> {
  try {
    // Do not name a method that is not set up or is off for apps.
    if (!(await LocalAuthentication.isEnrolledAsync())) return 'generic';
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
  locked = initialLocked; up = initialLocked; leftAt = null; authenticating = false; justUnlocked = false;
  holdSheets(initialLocked);
}
