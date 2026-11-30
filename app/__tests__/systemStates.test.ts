jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));
jest.mock('../src/lib/mmkv', () => ({ prefs: { getString: jest.fn(), set: jest.fn(), getBool: jest.fn(), remove: jest.fn() }, storage: {} }));
jest.mock('expo-updates', () => ({ channel: 'production' }));
jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: {
    configure: jest.fn(), logIn: jest.fn(async () => ({ customerInfo: {} })), restorePurchases: jest.fn(),
    isAnonymous: jest.fn(async () => true), logOut: jest.fn(),
  },
}));

import Purchases from 'react-native-purchases';
import { compareVersions, decideAppStatus, shouldSkipCheck, type AppConfigRow } from '../src/lib/appStatus';
import { ENTITLEMENT_ID, configurePurchases, restorePurchases } from '../src/lib/purchases';

const cfg = (o: Partial<AppConfigRow> = {}): AppConfigRow => ({
  min_version_ios: '1.0.0', min_version_android: '1.0.0', latest_version_ios: '1.0.0', latest_version_android: '1.0.0',
  maintenance: false, maintenance_message: null, ...o,
});

describe('compareVersions', () => {
  test('numeric, not lexical', () => {
    expect(compareVersions('1.10.0', '1.9.2')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.1')).toBe(-1);
    expect(compareVersions('2.0', '2.0.0')).toBe(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
  });
});

describe('decideAppStatus', () => {
  test('ok when versions match', () => expect(decideAppStatus({ config: cfg(), current: '1.0.0', os: 'ios' })).toBe('ok'));
  test('update-required below the minimum, per platform', () => {
    const c = cfg({ min_version_ios: '1.2.0', latest_version_ios: '1.2.0' });
    expect(decideAppStatus({ config: c, current: '1.1.9', os: 'ios' })).toBe('update-required');
    expect(decideAppStatus({ config: c, current: '1.1.9', os: 'android' })).toBe('ok');
  });
  test('update-available when behind latest but above min', () => {
    expect(decideAppStatus({ config: cfg({ latest_version_android: '1.3.0' }), current: '1.0.0', os: 'android' })).toBe('update-available');
  });
  test('maintenance wins', () => {
    expect(decideAppStatus({ config: cfg({ maintenance: true, min_version_ios: '9.0.0' }), current: '1.0.0', os: 'ios' })).toBe('maintenance');
  });
  test('error or missing config or unknown version is ok', () => {
    expect(decideAppStatus({ config: undefined, current: '1.0.0', os: 'ios' })).toBe('ok');
    expect(decideAppStatus({ config: null, current: '1.0.0', os: 'ios' })).toBe('ok');
    expect(decideAppStatus({ config: cfg({ min_version_ios: '9.0.0' }), current: null, os: 'ios' })).toBe('ok');
  });
  test('dev skip', () => {
    expect(decideAppStatus({ config: cfg({ maintenance: true }), current: '1.0.0', os: 'ios', skip: true })).toBe('ok');
    expect(shouldSkipCheck(true, undefined)).toBe(true);
    expect(shouldSkipCheck(true, '1')).toBe(false);
    expect(shouldSkipCheck(false, undefined)).toBe(false);
  });
});

describe('restorePurchases outcome', () => {
  const restore = Purchases.restorePurchases as jest.Mock;
  const info = (active: boolean) => ({ entitlements: { active: active ? { [ENTITLEMENT_ID]: { productIdentifier: 'couple_pro_annual' } } : {} } });
  beforeAll(() => { jest.spyOn(console, 'warn').mockImplementation(() => {}); });

  test('error when purchases are not configured', async () => {
    expect(await restorePurchases(undefined)).toBe('error');
    expect(restore).not.toHaveBeenCalled();
  });
  test('found / none / error once configured', async () => {
    process.env.EXPO_PUBLIC_RC_IOS_KEY = 'appl_test';
    process.env.EXPO_PUBLIC_RC_ANDROID_KEY = 'goog_test';
    configurePurchases();
    restore.mockResolvedValueOnce(info(true));
    expect(await restorePurchases(undefined)).toBe('found');
    restore.mockResolvedValueOnce(info(false));
    expect(await restorePurchases(undefined)).toBe('none');
    restore.mockRejectedValueOnce(new Error('network'));
    expect(await restorePurchases(undefined)).toBe('error');
  });
});
