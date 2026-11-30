const mockRpc = jest.fn();
const mockDelete = jest.fn();
jest.mock('react-native', () => ({ Platform: { OS: 'android', select: (o: any) => o.android } }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'pid' } } }, easConfig: null } }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: jest.fn(), getExpoPushTokenAsync: jest.fn() }));
jest.mock('../src/lib/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => mockRpc(...a), from: () => ({ delete: () => ({ eq: mockDelete }) }) },
}));

import * as mockNotifications from 'expo-notifications';
import { registerPushIfGranted, unregisterPush } from '../src/lib/pushRegistration';
import { shouldShowNotificationsPrompt, mapPermission } from '../src/lib/notificationsLogic';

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
  it('returns not_granted without calling the RPC', async () => {
    (mockNotifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
    expect(await registerPushIfGranted('u1')).toEqual({ ok: false, reason: 'not_granted' });
    expect(mockRpc).not.toHaveBeenCalled();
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
