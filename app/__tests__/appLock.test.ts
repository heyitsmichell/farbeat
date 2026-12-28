const store: Record<string, string | boolean> = {};
jest.mock('../src/lib/mmkv', () => ({
  prefs: {
    getString: (k: string) => (typeof store[k] === 'string' ? store[k] : undefined),
    getBool: (k: string) => (typeof store[k] === 'boolean' ? store[k] : undefined),
    set: (k: string, v: string | boolean) => { store[k] = v; },
    remove: (k: string) => { delete store[k]; },
  },
  storage: {},
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(), isEnrolledAsync: jest.fn(), authenticateAsync: jest.fn(),
  supportedAuthenticationTypesAsync: jest.fn(async () => []), AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2 },
  getEnrolledLevelAsync: jest.fn(), SecurityLevel: { NONE: 0, SECRET: 1 },
}));
const mockShield = { setShield: jest.fn(), hidePages: jest.fn(), showPages: jest.fn(), wasStopped: jest.fn(() => true) };
let mockHasShield = true;
jest.mock('../modules/fold-state', () => ({ setRecentsPreview: jest.fn(), getShield: () => (mockHasShield ? mockShield : null) }));
jest.mock('expo-store-review', () => ({ isAvailableAsync: jest.fn(), requestReview: jest.fn() }));

import { createElement } from 'react';
import { AppState, Platform } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import * as LA from 'expo-local-authentication';
import * as SR from 'expo-store-review';
import { en } from '../src/i18n/en';
import { AFTER_UNLOCK_MS, authenticate, handleAppState, isLocked, isLockedNow, isLockUp, setLockWithAuth, shouldLock, biometryMethod, useAppLockWatcher, useShouldCover, __reset } from '../src/lib/appLock';
import { setRecentsPreview } from '../modules/fold-state';
import { __resetQueue, holdUntilUnlock } from '../src/lib/lockGateQueue';
import { sheetsHeld } from '../src/lib/sheetMotion';
import { maybeAskForReview, reviewAllowed } from '../src/lib/review';
import { setHidePreviews, setLockEnabled, setRequireAfter, getLockEnabled } from '../src/theme/appearanceStore';

const la = LA as unknown as Record<string, jest.Mock>;
const sr = SR as unknown as Record<string, jest.Mock>;
const DAY = 86_400_000;

beforeEach(() => { Object.keys(store).forEach((k) => delete store[k]); jest.clearAllMocks(); __reset(false); });

describe('lock decision', () => {
  it.each([['immediate', 0, true], ['1m', 59_000, false], ['1m', 60_000, true], ['5m', 299_000, false], ['5m', 300_000, true], ['1h', 3_599_000, false], ['1h', 3_600_000, true]] as const)('%s after %i ms -> %s', (a, ms, want) => {
    expect(shouldLock(true, a, 1000, 1000 + ms)).toBe(want);
  });
  it('never locks when disabled or never left', () => {
    expect(shouldLock(false, 'immediate', 0, 1e9)).toBe(false);
    expect(shouldLock(true, 'immediate', null, 1e9)).toBe(false);
  });
  it('locks on return through AppState handling', () => {
    setLockEnabled(true); setRequireAfter('5m');
    handleAppState('background', 0); handleAppState('active', 60_000);
    expect(isLocked()).toBe(false);
    handleAppState('background', 0); handleAppState('active', 400_000);
    expect(isLocked()).toBe(true);
  });
});

describe('nothing opens while locked', () => {
  beforeEach(() => { jest.useFakeTimers(); __resetQueue(); setLockEnabled(true); setRequireAfter('1m'); });
  afterEach(() => { jest.useRealTimers(); });

  it('a clock set back locks (R2-C-04)', () => {
    expect(shouldLock(true, '1h', 10_000, 9_000)).toBe(true);
    expect(shouldLock(true, 'immediate', 10_000, 10_000)).toBe(true);
    expect(shouldLock(false, 'immediate', 10_000, 9_000)).toBe(false);
  });

  it('counts the time away before the active event arrives', () => {
    handleAppState('background', 0);
    expect(isLockedNow(59_000)).toBe(false);
    expect(isLockedNow(60_000)).toBe(true);
    expect(isLocked()).toBe(false);
  });

  it('opens the held one only after unlock, not at the Face ID bounce', async () => {
    const open = jest.fn();
    handleAppState('background', 0); handleAppState('active', 60_000);
    holdUntilUnlock(open);
    expect(sheetsHeld()).toBe(true);
    let answer!: (r: { success: boolean }) => void;
    la.authenticateAsync.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const done = authenticate();
    handleAppState('inactive'); handleAppState('active', 60_001);
    jest.advanceTimersByTime(5000);
    expect(open).not.toHaveBeenCalled();
    answer({ success: true });
    await done;
    expect(isLockUp()).toBe(true); // the lock is still going away
    expect(open).not.toHaveBeenCalled();
    jest.advanceTimersByTime(AFTER_UNLOCK_MS);
    expect(isLockUp()).toBe(false);
    expect(sheetsHeld()).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(400);
    handleAppState('active', 61_000);
    expect(isLocked()).toBe(false);
  });

  it('a failed prompt keeps everything waiting', async () => {
    const open = jest.fn();
    __reset(true);
    holdUntilUnlock(open);
    la.authenticateAsync.mockResolvedValueOnce({ success: false });
    await authenticate();
    jest.advanceTimersByTime(5000);
    expect(open).not.toHaveBeenCalled();
    expect(isLockedNow()).toBe(true);
  });
});

describe('enabling', () => {
  it('needs a successful auth', async () => {
    la.getEnrolledLevelAsync.mockResolvedValue(1);
    la.authenticateAsync.mockResolvedValueOnce({ success: false });
    expect(await setLockWithAuth(true)).toEqual({ ok: false, reason: 'failed' });
    expect(getLockEnabled()).toBe(false);
    la.authenticateAsync.mockResolvedValueOnce({ success: true });
    expect(await setLockWithAuth(true)).toEqual({ ok: true });
    expect(getLockEnabled()).toBe(true);
  });
  it('turning off needs auth too', async () => {
    setLockEnabled(true);
    la.authenticateAsync.mockResolvedValueOnce({ success: false });
    expect((await setLockWithAuth(false)).ok).toBe(false);
    expect(getLockEnabled()).toBe(true);
  });
  it('not enrolled: no prompt, friendly copy exists', async () => {
    la.getEnrolledLevelAsync.mockResolvedValue(0);
    expect(await setLockWithAuth(true)).toEqual({ ok: false, reason: 'not-enrolled' });
    expect(la.authenticateAsync).not.toHaveBeenCalled();
    expect(en.settings.appLock.notEnrolled).toBe('Set up Face ID or a passcode on your phone first.');
  });
});

describe('the answer', () => {
  it.each([
    [{ success: true }, 'ok'],
    [{ success: false, error: 'user_cancel' }, 'cancelled'],
    [{ success: false, error: 'system_cancel' }, 'interrupted'],
    [{ success: false, error: 'app_cancel' }, 'interrupted'],
    [{ success: false, error: 'lockout' }, 'failed'],
    [{ success: false }, 'failed'],
  ])('%j -> %s', async (result, want) => {
    la.authenticateAsync.mockResolvedValueOnce(result);
    expect(await authenticate()).toBe(want);
  });
  it('a throw is failed', async () => {
    la.authenticateAsync.mockRejectedValueOnce(new Error('x'));
    expect(await authenticate()).toBe('failed');
  });
  it('a cancelled settings question is still just failed', async () => {
    setLockEnabled(true);
    la.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' });
    expect(await setLockWithAuth(false)).toEqual({ ok: false, reason: 'failed' });
    expect(getLockEnabled()).toBe(true);
  });
});

describe('PIN or passcode only', () => {
  it('can turn the lock on without biometrics', async () => {
    la.getEnrolledLevelAsync.mockResolvedValue(1); la.isEnrolledAsync.mockResolvedValue(false);
    la.authenticateAsync.mockResolvedValueOnce({ success: true });
    expect(await setLockWithAuth(true)).toEqual({ ok: true });
  });
  it('names no method that does not work', async () => {
    la.supportedAuthenticationTypesAsync.mockResolvedValue([1, 2]);
    la.isEnrolledAsync.mockResolvedValue(false);
    expect(await biometryMethod()).toBe('generic');
    la.isEnrolledAsync.mockResolvedValue(true);
    expect(await biometryMethod()).not.toBe('generic');
    la.supportedAuthenticationTypesAsync.mockResolvedValue([]);
  });
});

describe('cover and previews', () => {
  const os = Platform.OS;
  const state = AppState.currentState;
  let listeners: ((s: typeof AppState.currentState) => void)[] = [];
  let tree: ReactTestRenderer;
  let covered = false;
  function Probe() { useAppLockWatcher(); covered = useShouldCover(); return null; }
  const go = async (s: typeof AppState.currentState) => {
    AppState.currentState = s;
    await act(async () => { [...listeners].forEach((f) => f(s)); });
  };
  const mount = async (platform: typeof Platform.OS) => {
    Platform.OS = platform;
    await act(async () => { tree = create(createElement(Probe)); });
  };
  beforeEach(() => {
    jest.useFakeTimers();
    listeners = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, f) => {
      listeners.push(f as (s: typeof AppState.currentState) => void);
      return { remove: () => { listeners = listeners.filter((x) => x !== f); } } as ReturnType<typeof AppState.addEventListener>;
    });
    AppState.currentState = 'active';
    setLockEnabled(true);
  });
  afterEach(async () => {
    await act(async () => { tree.unmount(); jest.runOnlyPendingTimers(); });
    jest.useRealTimers(); jest.restoreAllMocks(); Platform.OS = os; AppState.currentState = state;
  });

  const unlockWhileInactive = async () => {
    __reset(true);
    await mount('ios');
    await go('inactive');
    expect(covered).toBe(true);
    la.authenticateAsync.mockResolvedValueOnce({ success: true });
    await act(async () => { await authenticate(); });
  };

  it.each(['active', 'background'] as const)('no cover right after an unlock, until %s', async (next) => {
    await unlockWhileInactive();
    expect(covered).toBe(false);
    await go(next); // still inside the prompt's bounce window
    await go('inactive');
    expect(covered).toBe(true);
  });

  it('leaving straight after an unlock gets the cover at once', async () => {
    await unlockWhileInactive();
    await go('background');
    expect(covered).toBe(true);
  });

  it('Android turns previews off only with the lock and Hide previews both on', async () => {
    setLockEnabled(false);
    await mount('android');
    const last = () => (setRecentsPreview as jest.Mock).mock.lastCall?.[0];
    expect(last()).toBe(true);
    await act(async () => { setLockEnabled(true); });
    expect(last()).toBe(false);
    await act(async () => { setHidePreviews(false); });
    expect(last()).toBe(true);
    await act(async () => { setHidePreviews(true); });
    expect(last()).toBe(false);
  });
});

describe('Android shield', () => {
  const os = Platform.OS;
  const state = AppState.currentState;
  const calls = () => [mockShield.setShield, mockShield.hidePages, mockShield.showPages, mockShield.wasStopped].reduce((n, f) => n + f.mock.calls.length, 0);
  const leaveAndReturn = (away = 1000) => { handleAppState('background', 0); handleAppState('active', away); };
  beforeEach(() => {
    jest.useFakeTimers(); __resetQueue(); Platform.OS = 'android'; mockHasShield = true;
    mockShield.wasStopped.mockReturnValue(true); AppState.currentState = 'active';
    setLockEnabled(true); setRequireAfter('immediate');
  });
  afterEach(() => { jest.runOnlyPendingTimers(); jest.useRealTimers(); Platform.OS = os; AppState.currentState = state; });

  it('a short pause does not lock and releases the link (QA-P2-341)', () => {
    mockShield.wasStopped.mockReturnValue(false);
    const open = jest.fn();
    handleAppState('background', 0);
    expect(isLockedNow(10)).toBe(true);
    holdUntilUnlock(open);
    handleAppState('active', 10);
    jest.advanceTimersByTime(1000);
    expect(isLocked()).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
    expect(mockShield.hidePages).not.toHaveBeenCalled();
  });

  it('a real stop locks and keeps the pages hidden', () => {
    leaveAndReturn();
    expect(isLocked()).toBe(true);
    expect(mockShield.hidePages).toHaveBeenCalled();
    expect(mockShield.showPages).not.toHaveBeenCalled();
  });

  it('shows the pages when the return does not lock', () => {
    setRequireAfter('5m');
    leaveAndReturn();
    expect(mockShield.showPages).toHaveBeenCalled();
  });

  it('shows them on unlock, also after a failed prompt, not before', async () => {
    leaveAndReturn();
    la.authenticateAsync.mockResolvedValueOnce({ success: false });
    await authenticate();
    jest.advanceTimersByTime(500);
    expect(mockShield.showPages).not.toHaveBeenCalled();
    la.authenticateAsync.mockRejectedValueOnce(new Error('x'));
    await authenticate();
    jest.advanceTimersByTime(500);
    expect(mockShield.showPages).not.toHaveBeenCalled();
    la.authenticateAsync.mockResolvedValueOnce({ success: true });
    await authenticate();
    expect(mockShield.showPages).toHaveBeenCalled();
  });

  it('shows them after the lock is turned off, or the prompt for it fails', async () => {
    for (const success of [false, true]) {
      mockShield.showPages.mockClear();
      la.authenticateAsync.mockResolvedValueOnce({ success });
      await setLockWithAuth(false);
      expect(mockShield.showPages).toHaveBeenCalled();
      jest.advanceTimersByTime(500);
    }
  });

  it('shows them on an active right after a prompt', async () => {
    la.authenticateAsync.mockResolvedValueOnce({ success: true });
    await authenticate();
    mockShield.showPages.mockClear();
    handleAppState('active');
    expect(mockShield.showPages).toHaveBeenCalled();
  });

  it('tells the shield the setting, and hides at a locked cold start', async () => {
    let tree!: ReactTestRenderer;
    function Probe() { useAppLockWatcher(); return null; }
    setRequireAfter('1m');
    await act(async () => { tree = create(createElement(Probe)); });
    expect(mockShield.setShield).toHaveBeenLastCalledWith(true, 60_000);
    await act(async () => { setLockEnabled(false); });
    expect(mockShield.setShield).toHaveBeenLastCalledWith(false, 60_000);
    await act(async () => { tree.unmount(); });
    setLockEnabled(true); mockShield.hidePages.mockClear();
    jest.isolateModules(() => {
      require('react-native').Platform.OS = 'android';
      require('../src/lib/appLock');
    });
    expect(mockShield.hidePages).toHaveBeenCalledTimes(1);
  });

  it('iOS calls none of it', async () => {
    Platform.OS = 'ios';
    leaveAndReturn();
    la.authenticateAsync.mockResolvedValueOnce({ success: true });
    await authenticate();
    expect(calls()).toBe(0);
  });

  it('a build without the native functions behaves as before', () => {
    mockHasShield = false;
    leaveAndReturn();
    expect(isLocked()).toBe(true);
    expect(calls()).toBe(0);
  });
});

describe('leaving around a prompt (QA-P2-345)', () => {
  const os = Platform.OS;
  const state = AppState.currentState;
  const go = (s: 'active' | 'background' | 'inactive', now: number) => { AppState.currentState = s; handleAppState(s, now); };
  /** Opens a prompt; the returned function answers it. */
  const prompt = (start: () => Promise<unknown>) => {
    let answer!: (r: { success: boolean }) => void;
    la.authenticateAsync.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const done = start();
    return async (success: boolean) => { answer({ success }); await done; };
  };
  const unlock = async () => { __reset(true); await prompt(authenticate)(true); };
  beforeEach(() => {
    jest.useFakeTimers({ now: 0 }); __resetQueue(); Platform.OS = 'android'; mockHasShield = true;
    mockShield.wasStopped.mockReturnValue(true); AppState.currentState = 'active';
    setLockEnabled(true); setRequireAfter('immediate');
  });
  afterEach(() => { jest.runOnlyPendingTimers(); jest.useRealTimers(); Platform.OS = os; AppState.currentState = state; });

  it.each([1000, 21_000])('leaving right after an unlock locks, back after %i ms', async (away) => {
    await unlock();
    go('background', 200); go('active', 200 + away);
    expect(isLocked()).toBe(true);
  });

  it('a late active after the unlock does not lock', async () => {
    await unlock();
    mockShield.wasStopped.mockReturnValue(false);
    go('active', 50);
    expect(isLocked()).toBe(false);
  });

  it('old Android: the PIN screen is not leaving', async () => {
    __reset(true);
    let stopped = false;
    mockShield.wasStopped.mockImplementation(() => { const s = stopped; stopped = false; return s; });
    const open = jest.fn();
    const answer = prompt(authenticate);
    stopped = true; go('background', 0);
    holdUntilUnlock(open);
    await answer(true);
    go('active', 100);
    jest.advanceTimersByTime(5000);
    expect(isLocked()).toBe(false);
    expect(la.authenticateAsync).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each(['before', 'after'])('Home during the settings question locks, answer %s the return', async (when) => {
    const answer = prompt(() => setLockWithAuth(false));
    go('background', 0);
    if (when === 'before') { await answer(false); go('active', 5000); } else { go('active', 5000); expect(isLocked()).toBe(false); await answer(false); }
    expect(isLocked()).toBe(true);
    expect(la.authenticateAsync).toHaveBeenCalledTimes(1);
  });

  it('cancelling without leaving does not lock, and releases a held link', async () => {
    mockShield.wasStopped.mockReturnValue(false);
    const open = jest.fn();
    const answer = prompt(() => setLockWithAuth(false));
    go('background', 0); holdUntilUnlock(open); go('active', 10);
    await answer(false);
    expect(isLocked()).toBe(false);
    expect(mockShield.showPages).toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('a short absence right after an unlock stays open with a minute to spare', async () => {
    setRequireAfter('1m');
    await unlock();
    go('background', 100); go('active', 5000);
    expect(isLocked()).toBe(false);
  });

  it('iOS: inactive and active around Face ID do not lock', async () => {
    Platform.OS = 'ios';
    __reset(true);
    const answer = prompt(authenticate);
    go('inactive', 0);
    await answer(true);
    go('active', 2000);
    expect(isLocked()).toBe(false);
  });
});

describe('review throttling', () => {
  const base = { now: 200 * DAY, firstLaunch: 0, lastAsk: null as number | null, count: 0 };
  it('waits 7 days after install', () => {
    expect(reviewAllowed({ ...base, now: 6 * DAY })).toBe(false);
    expect(reviewAllowed({ ...base, now: 7 * DAY })).toBe(true);
  });
  it('120 day gap', () => {
    expect(reviewAllowed({ ...base, lastAsk: base.now - 119 * DAY, count: 1 })).toBe(false);
    expect(reviewAllowed({ ...base, lastAsk: base.now - 120 * DAY, count: 1 })).toBe(true);
  });
  it('max 3 ever', () => { expect(reviewAllowed({ ...base, count: 3 })).toBe(false); });
  it('asks once, records it, and skips when locked or unavailable', async () => {
    store['review-first-launch'] = '0';
    sr.isAvailableAsync.mockResolvedValue(true);
    expect(await maybeAskForReview('letter-opened', 10 * DAY)).toBe(true);
    expect(sr.requestReview).toHaveBeenCalledTimes(1);
    expect(await maybeAskForReview('memory-saved', 11 * DAY)).toBe(false);
    __reset(true);
    expect(await maybeAskForReview('memory-saved', 500 * DAY)).toBe(false);
    __reset(false); sr.isAvailableAsync.mockResolvedValue(false);
    expect(await maybeAskForReview('memory-saved', 500 * DAY)).toBe(false);
  });
});
