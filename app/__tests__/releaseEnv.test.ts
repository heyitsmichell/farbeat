jest.mock('react-native', () => ({ Platform: { select: (o: any) => o.android } }));
jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
const mockPurchases = { configure: jest.fn(), isAnonymous: jest.fn(), logOut: jest.fn() };
jest.mock('react-native-purchases', () => ({ __esModule: true, default: mockPurchases }));
const mockUpdates: { channel: string | null } = { channel: null };
jest.mock('expo-updates', () => ({
  get channel() { return mockUpdates.channel; },
}));

import appConfig, { assertReleaseEnv } from '../app.config';

{ // releaseEnv
const base = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://abcdefgh.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon',
  EAS_BUILD_PLATFORM: 'android',
};
const mk = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

describe('assertReleaseEnv', () => {
  it('does not check non-EAS builds', () => {
    expect(() => assertReleaseEnv(mk({}))).not.toThrow();
  });
  it('allows a Test Store key on preview', () => {
    expect(() => assertReleaseEnv(mk({ ...base, EAS_BUILD_PROFILE: 'preview', EXPO_PUBLIC_RC_ANDROID_KEY: 'test_abc' }))).not.toThrow();
  });
  it('refuses a Test Store key on production', () => {
    expect(() => assertReleaseEnv(mk({ ...base, EAS_BUILD_PROFILE: 'production', EXPO_PUBLIC_RC_ANDROID_KEY: 'test_abc' }))).toThrow(/Test Store/);
  });
  it('allows a real key on production', () => {
    expect(() => assertReleaseEnv(mk({ ...base, EAS_BUILD_PROFILE: 'production', EXPO_PUBLIC_RC_ANDROID_KEY: 'goog_abc', EXPO_PUBLIC_TURNSTILE_SITE_KEY: '0x4' }))).not.toThrow();
  });
  it('refuses a missing Turnstile key on production only', () => {
    expect(() => assertReleaseEnv(mk({ ...base, EAS_BUILD_PROFILE: 'production', EXPO_PUBLIC_RC_ANDROID_KEY: 'goog_abc' }))).toThrow(/TURNSTILE/);
    expect(() => assertReleaseEnv(mk({ ...base, EAS_BUILD_PROFILE: 'preview', EXPO_PUBLIC_RC_ANDROID_KEY: 'goog_abc' }))).not.toThrow();
  });
  it('refuses a placeholder URL on preview', () => {
    expect(() => assertReleaseEnv(mk({ ...base, EAS_BUILD_PROFILE: 'preview', EXPO_PUBLIC_SUPABASE_URL: 'https://STAGING_REF.supabase.co', EXPO_PUBLIC_RC_ANDROID_KEY: 'goog_abc' }))).toThrow();
  });
  it('refuses a non-https Supabase URL on preview and production', () => {
    expect(() => assertReleaseEnv(mk({ ...base, EAS_BUILD_PROFILE: 'preview', EXPO_PUBLIC_SUPABASE_URL: 'http://abcdefgh.supabase.co', EXPO_PUBLIC_RC_ANDROID_KEY: 'goog_abc' }))).toThrow(/https/);
  });
  it('refuses a missing anon key on preview', () => {
    const { EXPO_PUBLIC_SUPABASE_ANON_KEY: _omit, ...rest } = base;
    expect(() => assertReleaseEnv(mk({ ...rest, EAS_BUILD_PROFILE: 'preview', EXPO_PUBLIC_RC_ANDROID_KEY: 'goog_abc' }))).toThrow();
  });
});

describe('testStoreKeyAllowed', () => {
  it.each([
    [true, null, true],
    [false, 'preview', true],
    [false, 'production', false],
    [false, null, false],
    [false, '', false],
  ])('dev=%s channel=%s -> %s', (dev, channel, want) => {
    const { testStoreKeyAllowed } = require('../src/lib/purchases');
    expect(testStoreKeyAllowed(dev, channel)).toBe(want);
  });
});

describe('configurePurchases with a Test Store key', () => {
  const OLD_ENV = process.env.EXPO_PUBLIC_RC_ANDROID_KEY;
  beforeEach(() => {
    jest.resetModules();
    mockPurchases.configure.mockClear();
    process.env.EXPO_PUBLIC_RC_ANDROID_KEY = 'test_abc';
    (global as any).__DEV__ = false;
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    process.env.EXPO_PUBLIC_RC_ANDROID_KEY = OLD_ENV;
    jest.restoreAllMocks();
  });

  it('refuses on the production channel', () => {
    mockUpdates.channel = 'production';
    require('../src/lib/purchases').configurePurchases();
    expect(mockPurchases.configure).not.toHaveBeenCalled();
  });
  it('configures on the preview channel', () => {
    mockUpdates.channel = 'preview';
    require('../src/lib/purchases').configurePurchases();
    expect(mockPurchases.configure).toHaveBeenCalledWith({ apiKey: 'test_abc' });
  });
});
}

describe('logOutPurchaser', () => {
  beforeEach(() => { jest.resetModules(); jest.clearAllMocks(); (global as any).__DEV__ = true; process.env.EXPO_PUBLIC_RC_ANDROID_KEY = 'goog_x'; });
  const load = () => require('../src/lib/purchases');
  it('skips when not configured', async () => {
    await load().logOutPurchaser();
    expect(mockPurchases.isAnonymous).not.toHaveBeenCalled();
  });
  it('skips logOut when anonymous', async () => {
    const m = load(); m.configurePurchases(); mockPurchases.isAnonymous.mockResolvedValue(true);
    await m.logOutPurchaser();
    expect(mockPurchases.logOut).not.toHaveBeenCalled();
  });
  it('logs out when identified, swallows errors', async () => {
    const m = load(); m.configurePurchases(); mockPurchases.isAnonymous.mockResolvedValue(false); mockPurchases.logOut.mockRejectedValue(new Error('x'));
    await expect(m.logOutPurchaser()).resolves.toBeUndefined();
    expect(mockPurchases.logOut).toHaveBeenCalled();
  });
});

describe('iOS minimum version', () => {
  it('is 17.0 for the app, matching the widget target', () => {
    expect(appConfig({ config: {} } as never).ios?.deploymentTarget).toBe('17.0');
    expect(require('../targets/quick-heart/expo-target.config.js')({}).deploymentTarget).toBe('17.0');
  });
});

// QA-P2-377: git ignores google-services.json, so EAS gets it as a file variable whose value is the path on the build machine.
describe('Firebase file', () => {
  const OLD = process.env.GOOGLE_SERVICES_JSON;
  afterEach(() => { if (OLD === undefined) delete process.env.GOOGLE_SERVICES_JSON; else process.env.GOOGLE_SERVICES_JSON = OLD; });
  const file = () => appConfig({ config: {} } as never).android?.googleServicesFile;

  it('uses the path EAS gives', () => {
    process.env.GOOGLE_SERVICES_JSON = '/home/expo/secrets/google-services.json';
    expect(file()).toBe('/home/expo/secrets/google-services.json');
  });
  it('uses the local file everywhere else', () => {
    delete process.env.GOOGLE_SERVICES_JSON;
    expect(file()).toBe('./google-services.json');
  });
});
