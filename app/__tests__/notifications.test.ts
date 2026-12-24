const mockRpc = jest.fn();
const mockDelete = jest.fn();
jest.mock('react-native', () => ({ Platform: { OS: 'android', select: (o: any) => o.android } }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'pid' } } }, easConfig: null } }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: jest.fn(), getExpoPushTokenAsync: jest.fn(), setNotificationChannelAsync: jest.fn(), AndroidImportance: { HIGH: 4 } }));
jest.mock('../src/lib/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => mockRpc(...a), from: () => ({ delete: () => ({ eq: mockDelete }) }) },
}));

import * as mockNotifications from 'expo-notifications';
import { registerPushIfGranted, unregisterPush } from '../src/lib/pushRegistration';
import { shouldShowNotificationsPrompt, mapPermission } from '../src/lib/notificationsLogic';
import { decideTapTarget, isTargetAlreadyOnTop, defaultWidgetPlatform, CALL_WINDOW_MS } from '../src/lib/notificationsLogic';

describe('registerPushIfGranted', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    jest.clearAllMocks();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    (mockNotifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
    (mockNotifications.getExpoPushTokenAsync as jest.Mock).mockResolvedValue({ data: 'ExponentPushToken[abc]' });
    mockRpc.mockResolvedValue({ error: null });
  });
  afterEach(() => warn.mockRestore());

  it('registers through the RPC, not a table upsert', async () => {
    const r = await registerPushIfGranted('u1');
    expect(mockRpc).toHaveBeenCalledWith('register_push_token', { p_token: 'ExponentPushToken[abc]', p_platform: 'android' });
    expect(r).toEqual({ ok: true, token: 'ExponentPushToken[abc]' });
  });
  it('iOS: returns not_granted without calling the RPC', async () => {
    const rn = require('react-native');
    rn.Platform.OS = 'ios';
    try {
      (mockNotifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
      expect(await registerPushIfGranted('u1')).toEqual({ ok: false, reason: 'not_granted' });
      expect(mockRpc).not.toHaveBeenCalled();
    } finally { rn.Platform.OS = 'android'; }
  });
  it('Android: registers even when notifications are off, so silent widget refresh pushes still arrive (R15-30)', async () => {
    (mockNotifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
    expect(await registerPushIfGranted('u1')).toEqual({ ok: true, token: 'ExponentPushToken[abc]' });
    expect(mockRpc).toHaveBeenCalledWith('register_push_token', { p_token: 'ExponentPushToken[abc]', p_platform: 'android' });
  });
  it('makes the Android category the server sends to, and still registers if that fails (QA-P2-189)', async () => {
    (mockNotifications.setNotificationChannelAsync as jest.Mock).mockRejectedValueOnce(new Error('no'));
    expect(await registerPushIfGranted('u1')).toEqual({ ok: true, token: 'ExponentPushToken[abc]' });
    expect(mockNotifications.setNotificationChannelAsync).toHaveBeenCalledWith('default', { name: 'Farbeat', importance: 4 });
  });
  it('returns no_token when Expo gives none', async () => {
    (mockNotifications.getExpoPushTokenAsync as jest.Mock).mockResolvedValue({ data: '' });
    expect(await registerPushIfGranted('u1')).toEqual({ ok: false, reason: 'no_token' });
  });
  it('returns save_failed when the RPC errors', async () => {
    const error = { message: 'boom' };
    mockRpc.mockResolvedValue({ error });
    expect(await registerPushIfGranted('u1')).toEqual({ ok: false, reason: 'save_failed', error });
  });
  it('returns error when something throws', async () => {
    (mockNotifications.getPermissionsAsync as jest.Mock).mockRejectedValue(new Error('x'));
    const r = await registerPushIfGranted('u1');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('error');
  });
});

describe('unregisterPush', () => {
  it('deletes this device token row', async () => {
    (mockNotifications.getExpoPushTokenAsync as jest.Mock).mockResolvedValue({ data: 'tok' });
    mockDelete.mockResolvedValue({});
    await unregisterPush();
    expect(mockDelete).toHaveBeenCalledWith('token', 'tok');
  });
});

describe('notification prompt eligibility', () => {
  const ok = { status: 'undetermined' as const, alreadyShown: false, paired: true, onToday: true, live: false, busyScreen: false };
  test('shows when everything lines up', () => expect(shouldShowNotificationsPrompt(ok)).toBe(true));
  test.each([
    [{ status: 'granted' }], [{ status: 'denied' }], [{ status: null }], [{ alreadyShown: true }],
    [{ paired: false }], [{ onToday: false }], [{ live: true }], [{ busyScreen: true }],
  ])('blocked by %j', (o) => expect(shouldShowNotificationsPrompt({ ...ok, ...o } as never)).toBe(false));
  test('mapPermission', () => {
    expect(mapPermission({ granted: true, status: 'granted' })).toBe('granted');
    expect(mapPermission({ granted: false, status: 'denied' })).toBe('denied');
    expect(mapPermission({ granted: false, status: 'undetermined' })).toBe('undetermined');
  });
});

describe('notification permission mapping (Android)', () => {
  it('treats denied-but-can-ask as undetermined', () => {
    const { mapPermission } = require('../src/lib/notificationsLogic');
    expect(mapPermission({ status: 'denied', canAskAgain: true })).toBe('undetermined');
    expect(mapPermission({ status: 'denied', canAskAgain: false })).toBe('denied');
    expect(mapPermission({ status: 'granted', granted: true })).toBe('granted');
  });
});

// Merged from softScreens.test.ts (2026-12-04 cleanup)
describe('softScreens', () => {
  const NOW = Date.parse('2026-11-30T12:00:00Z');
  const base = { now: NOW, myId: 'me', proposals: null, letters: null };

  describe('notification tap expiry', () => {
    const call = { kind: 'call_proposal', call_id: 'c1', status: 'pending' };
    it('routes a still-open call to Together', () => {
      const at = new Date(NOW + 60_000).toISOString();
      expect(decideTapTarget(call, { ...base, proposals: [{ id: 'c1', at, status: 'pending' }] })).toEqual({ pathname: '/together' });
    });
    it('sends a passed call window to moment-passed with the time', () => {
      const at = new Date(NOW - CALL_WINDOW_MS - 1000).toISOString();
      expect(decideTapTarget(call, { ...base, proposals: [{ id: 'c1', at, status: 'pending' }] })).toEqual({ pathname: '/moment-passed', params: { kind: 'call', detail: at } });
    });
    it('treats a proposal that is gone as passed, and an unchecked one as valid', () => {
      expect(decideTapTarget(call, { ...base, proposals: [] })?.pathname).toBe('/moment-passed');
      expect(decideTapTarget(call, base)).toEqual({ pathname: '/together' });
    });
    it('letter already opened by me goes to moment-passed; unopened opens the letter', () => {
      const d = { kind: 'letter_sent', letter_id: 'l1' };
      const opened = [{ id: 'l1', recipient_id: 'me', opened_at: '2026-11-29T10:00:00Z' }];
      expect(decideTapTarget(d, { ...base, letters: opened })).toEqual({ pathname: '/moment-passed', params: { kind: 'letter' } });
      expect(decideTapTarget(d, { ...base, letters: [{ ...opened[0], opened_at: null }] })).toEqual({ pathname: '/letters/l1' });
      expect(decideTapTarget(d, base)).toEqual({ pathname: '/letters/l1' });
    });
  it('a video push opens that video, or the list without an id', () => {
    expect(decideTapTarget({ kind: 'video', video_id: 'v1' }, base)).toEqual({ pathname: '/video/v1' });
    expect(decideTapTarget({ kind: 'video' }, base)).toEqual({ pathname: '/video' });
    expect(isTargetAlreadyOnTop({ pathname: '/video/v1' }, '/video/v1')).toBe(true);
  });
    it('ignores other kinds', () => expect(decideTapTarget({ kind: 'tap' }, base)).toBeNull());
  });

  describe('add-widget default platform', () => {
    it('follows the phone', () => {
      expect(defaultWidgetPlatform('ios')).toBe('ios');
      expect(defaultWidgetPlatform('android')).toBe('android');
    });
  });
});

describe('isTargetAlreadyOnTop', () => {
  const to = decideTapTarget({ kind: 'twenty', game_id: 'g1' }, { now: 0, myId: 'me', proposals: null, letters: null })!;
  it('is true only when that same game is the current path', () => {
    expect(isTargetAlreadyOnTop(to, '/games/g1')).toBe(true);
  });
  it('still navigates to another game, from elsewhere, and on a cold start', () => {
    expect(isTargetAlreadyOnTop(to, '/games/g2')).toBe(false);
    expect(isTargetAlreadyOnTop(to, '/games')).toBe(false);
    expect(isTargetAlreadyOnTop(to, '/')).toBe(false);
  });
  it('leaves other targets and targets with params alone', () => {
    expect(isTargetAlreadyOnTop({ pathname: '/listen' }, '/listen')).toBe(false);
    expect(isTargetAlreadyOnTop({ pathname: '/games/g1', params: { a: 'b' } }, '/games/g1')).toBe(false);
  });
});
