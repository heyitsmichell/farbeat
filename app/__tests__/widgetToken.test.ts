// The widget token: mint again when the native one is gone, and revoke only this phone's on sign-out.
import { clearWidgetCredentialsEverywhere, ensureWidgetCredentials, signOutWidgets } from '../src/widgets/credentials';
import { signOutEverywhere } from '../src/lib/signOut';

const mockStore = new Map<string, string>();
const mockRead = jest.fn(async (k: string) => mockStore.get(k) ?? null);
const mockRpc = jest.fn();
const mockNative: { hasWidgetToken?: () => boolean } = {};
const mockSave = jest.fn((_c: unknown) => true);
jest.mock('expo-secure-store', () => ({
  getItemAsync: (k: string) => mockRead(k),
  setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockStore.delete(k); },
}));
jest.mock('expo-constants', () => ({ expoConfig: {} }));
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => new Proxy({}, { get: (_, k) => k === 'setWidgetCredentials' ? mockSave : k === 'hasWidgetToken' ? mockNative.hasWidgetToken : () => {} }) }));
jest.mock('../src/widgets/CoupleWidget', () => ({ resetCoupleWidget: jest.fn() }));
const mockEndNotification = jest.fn(async () => {});
const mockEndActivity = jest.fn(async () => {});
jest.mock('../src/widgets/VisitNotification', () => ({ endVisitNotification: () => mockEndNotification() }));
jest.mock('../src/widgets/VisitLiveActivity', () => ({ endVisitActivity: () => mockEndActivity() }));
jest.mock('../src/lib/data', () => ({ newId: () => 'new-id' }));
jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a), auth: { signOut: async () => ({ error: null }) } } }));
jest.mock('../src/lib/pushRegistration', () => ({ unregisterPush: async () => {} }));
jest.mock('../src/lib/listenApi', () => ({ disposeListenChannel: async () => {} }));

const mints = () => mockRpc.mock.calls.filter((c) => c[0] === 'mint_widget_token').length;
const revokes = () => mockRpc.mock.calls.filter((c) => c[0] === 'revoke_widget_tokens');

beforeEach(() => {
  mockStore.clear();
  mockStore.set('widget_device_id', 'phone-1').set('widget_token_minted_at', String(Date.now()));
  mockRpc.mockReset().mockResolvedValue({ data: 'token', error: null });
  mockRead.mockClear();
  mockSave.mockClear();
  mockNative.hasWidgetToken = () => true;
});

describe('ensureWidgetCredentials', () => {
  it('mints when the native token is gone though minted recently', async () => {
    mockNative.hasWidgetToken = () => false;
    await ensureWidgetCredentials('Sam');
    expect(mints()).toBe(1);
    expect(mockSave).toHaveBeenCalled();
  });
  it('does not mint when it is there', async () => {
    await ensureWidgetCredentials('Sam');
    expect(mints()).toBe(0);
  });
  it('does not mint on a native build without the function, or when it throws', async () => {
    delete mockNative.hasWidgetToken;
    await ensureWidgetCredentials('Sam');
    mockNative.hasWidgetToken = () => { throw new Error('x'); };
    jest.spyOn(console, 'warn').mockImplementationOnce(() => {});
    await ensureWidgetCredentials('Sam');
    expect(mints()).toBe(0);
  });
  it('two calls at once mint once', async () => {
    mockNative.hasWidgetToken = () => false;
    await Promise.all([ensureWidgetCredentials('Sam'), ensureWidgetCredentials('Sam')]);
    expect(mints()).toBe(1);
  });
  it('a wipe while minting does not write the token back', async () => {
    mockNative.hasWidgetToken = () => false;
    let answer: (v: unknown) => void = () => {};
    mockRpc.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    const minting = ensureWidgetCredentials('Sam');
    while (!mints()) await Promise.resolve(); // the server has been asked
    await clearWidgetCredentialsEverywhere();
    answer({ data: 'token', error: null });
    await minting;
    expect(mockSave).not.toHaveBeenCalled();
  });
  it('an unreadable SecureStore gives no new device id and no mint', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockStore.clear();
    mockRead.mockRejectedValueOnce(new Error('locked'));
    await ensureWidgetCredentials('Sam'); // mint time unreadable
    mockRead.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('locked'));
    await ensureWidgetCredentials('Sam'); // device id unreadable
    expect(mints()).toBe(0);
    expect(mockStore.size).toBe(0);
    warn.mockRestore();
  });
});

describe('clearing', () => {
  it('a mint waits for a clear that is still running, so the late wipe cannot take the new token', async () => {
    let revoked: (v: unknown) => void = () => {};
    mockRpc.mockImplementationOnce(() => new Promise((r) => { revoked = r; }));
    const clearing = clearWidgetCredentialsEverywhere();
    const minting = ensureWidgetCredentials('Sam'); // paired again meanwhile
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(mints()).toBe(0);
    revoked({ data: null, error: null });
    await Promise.all([clearing, minting]);
    expect(mints()).toBe(1);
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockStore.has('widget_token_minted_at')).toBe(true);
  });
  it('does not ask the server without a token, and still resets the widgets', async () => {
    mockNative.hasWidgetToken = () => false;
    const { resetCoupleWidget } = require('../src/widgets/CoupleWidget');
    resetCoupleWidget.mockClear();
    await clearWidgetCredentialsEverywhere();
    expect(revokes()).toEqual([]);
    expect(resetCoupleWidget).toHaveBeenCalledTimes(1);
    expect(mockStore.has('widget_token_minted_at')).toBe(false);
  });
});

describe('visit-day surfaces', () => {
  beforeEach(() => { mockEndNotification.mockClear(); mockEndActivity.mockClear(); });
  const ended = () => { expect(mockEndNotification).toHaveBeenCalledTimes(1); expect(mockEndActivity).toHaveBeenCalledTimes(1); };

  it('end on unpair without waiting for the server, also when the revoke fails', async () => {
    let fail: (e: unknown) => void = () => {};
    mockRpc.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    const clearing = clearWidgetCredentialsEverywhere();
    ended();
    fail(new Error('offline'));
    await clearing;
  });
  it('end on sign-out', async () => {
    await signOutWidgets();
    ended();
  });
  it('a failure there does not stop the widget wipe', async () => {
    const { resetCoupleWidget } = require('../src/widgets/CoupleWidget');
    resetCoupleWidget.mockClear();
    mockEndNotification.mockRejectedValueOnce(new Error('x'));
    mockEndActivity.mockImplementationOnce(() => { throw new Error('y'); });
    await clearWidgetCredentialsEverywhere();
    expect(resetCoupleWidget).toHaveBeenCalledTimes(1);
    expect(mockStore.has('widget_token_minted_at')).toBe(false);
  });
});

describe('revoking', () => {
  it("sign-out sends this phone's device id", async () => {
    await signOutEverywhere();
    expect(revokes()).toEqual([['revoke_widget_tokens', { p_device_id: 'phone-1' }]]);
  });
  it('falls back to no arguments on a server without the argument', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
    await signOutEverywhere();
    expect(revokes()).toEqual([['revoke_widget_tokens', { p_device_id: 'phone-1' }], ['revoke_widget_tokens', undefined]]);
  });
  it('does not fall back on other errors', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: 'XX000' } });
    await signOutEverywhere();
    expect(revokes()).toHaveLength(1);
  });
  it('skips the call without a device id', async () => {
    mockStore.clear();
    await signOutEverywhere();
    expect(revokes()).toEqual([]);
    expect(mockStore.has('widget_device_id')).toBe(false);
  });
  it('revokes all when the device id cannot be read', async () => {
    mockRead.mockRejectedValueOnce(new Error('locked'));
    await signOutEverywhere();
    expect(revokes()).toEqual([['revoke_widget_tokens', undefined]]);
  });
  it('unpairing revokes all', async () => {
    await clearWidgetCredentialsEverywhere();
    expect(revokes()).toEqual([['revoke_widget_tokens', undefined]]);
  });
});
