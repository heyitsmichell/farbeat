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
}));
jest.mock('expo-store-review', () => ({ isAvailableAsync: jest.fn(), requestReview: jest.fn() }));

import * as LA from 'expo-local-authentication';
import * as SR from 'expo-store-review';
import { en } from '../src/i18n/en';
import { AFTER_UNLOCK_MS, authenticate, handleAppState, isLocked, isLockedNow, isLockUp, setLockWithAuth, shouldLock, __reset } from '../src/lib/appLock';
import { __resetQueue, holdUntilUnlock } from '../src/lib/lockGateQueue';
import { sheetsHeld } from '../src/lib/sheetMotion';
import { maybeAskForReview, reviewAllowed } from '../src/lib/review';
import { setLockEnabled, setRequireAfter, getLockEnabled } from '../src/theme/appearanceStore';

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
    la.hasHardwareAsync.mockResolvedValue(true); la.isEnrolledAsync.mockResolvedValue(true);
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
    la.hasHardwareAsync.mockResolvedValue(true); la.isEnrolledAsync.mockResolvedValue(false);
    expect(await setLockWithAuth(true)).toEqual({ ok: false, reason: 'not-enrolled' });
    expect(la.authenticateAsync).not.toHaveBeenCalled();
    expect(en.settings.appLock.notEnrolled).toBe('Set up Face ID or a passcode on your phone first.');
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
