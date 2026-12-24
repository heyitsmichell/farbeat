import { createHash } from 'crypto';
import { connectProvider, startProviderSignIn } from '../src/lib/authActions';
import { GOOGLE_WEB_CLIENT_ID, googleProblem } from '../src/lib/authProviders';

const mockGoogle = { configure: jest.fn(), checkPlayServices: jest.fn(), presentExplicitSignIn: jest.fn(), signOut: jest.fn() };
const mockAuth = { signInWithIdToken: jest.fn(), linkIdentity: jest.fn() };
jest.mock('react-native-nitro-google-signin', () => ({ GoogleOneTapSignIn: mockGoogle }));
jest.mock('../src/lib/supabase', () => ({ supabase: { get auth() { return mockAuth; } } }));
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, getBoolean: () => undefined, getNumber: () => undefined, set: () => {}, remove: () => {}, addOnValueChangedListener: () => ({ remove: () => {} }) }) }));
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('crypto').randomUUID(),
  CryptoDigestAlgorithm: { SHA256: 'sha256' },
  digestStringAsync: async (a: string, s: string) => jest.requireActual('crypto').createHash(a).update(s).digest('hex'),
}));

const google = { provider: 'google', mode: 'on' } as const;
beforeEach(() => {
  jest.resetAllMocks();
  mockGoogle.checkPlayServices.mockResolvedValue(undefined);
  mockGoogle.signOut.mockResolvedValue(undefined);
  mockGoogle.presentExplicitSignIn.mockResolvedValue({ type: 'success', data: { idToken: 'tok' } });
  mockAuth.signInWithIdToken.mockResolvedValue({ error: null });
  mockAuth.linkIdentity.mockResolvedValue({ error: null });
});

test('signs in: Google gets the hashed nonce, our server the raw one, and the phone forgets the Google details', async () => {
  expect(await startProviderSignIn(google)).toEqual({ ok: true, msg: null });
  const asked = mockGoogle.configure.mock.calls[0][0];
  const sent = mockAuth.signInWithIdToken.mock.calls[0][0];
  expect(asked.webClientId).toBe(GOOGLE_WEB_CLIENT_ID);
  expect(sent).toMatchObject({ provider: 'google', token: 'tok' });
  expect(asked.nonce).toBe(createHash('sha256').update(sent.nonce).digest('hex'));
  expect(mockGoogle.signOut).toHaveBeenCalled();
});

test('every try uses a new nonce', async () => {
  await startProviderSignIn(google); await startProviderSignIn(google);
  const [a, b] = mockAuth.signInWithIdToken.mock.calls.map((c) => c[0].nonce);
  expect(a).not.toBe(b);
});

test('closing the Google sheet says nothing and sends nothing', async () => {
  mockGoogle.presentExplicitSignIn.mockResolvedValue({ type: 'cancelled' });
  expect(await startProviderSignIn(google)).toEqual({ ok: false, msg: null });
  expect(mockAuth.signInWithIdToken).not.toHaveBeenCalled();
});

test('other problems get plain words', async () => {
  mockGoogle.presentExplicitSignIn.mockResolvedValueOnce({ type: 'noSavedCredentialFound' });
  expect((await startProviderSignIn(google)).msg).toMatch(/no Google account on this phone/);
  mockGoogle.checkPlayServices.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'PLAY_SERVICES_NOT_AVAILABLE' }));
  expect((await startProviderSignIn(google)).msg).toMatch(/can’t use Google sign-in/);
  mockAuth.signInWithIdToken.mockResolvedValueOnce({ error: { message: 'Bad ID token' } });
  expect((await startProviderSignIn(google)).msg).toMatch(/didn’t work this time/);
  mockAuth.signInWithIdToken.mockRejectedValueOnce(new Error('Network request failed'));
  expect((await startProviderSignIn(google)).msg).toMatch(/didn’t work this time/);
  expect(googleProblem(Object.assign(new Error('x'), { code: 'DEVELOPER_ERROR' }))).toBe('failed');
  expect(googleProblem(null)).toBe('failed');
});

test('connecting in Settings adds Google to the open account and never signs in as someone else', async () => {
  expect(await connectProvider(google)).toEqual({ ok: true, msg: null });
  expect(mockAuth.signInWithIdToken).not.toHaveBeenCalled();
  mockAuth.linkIdentity.mockResolvedValueOnce({ error: { code: 'identity_already_exists' } });
  expect((await connectProvider(google)).msg).toMatch(/already opens another Farbeat space/);
  mockAuth.linkIdentity.mockResolvedValueOnce({ error: { code: 'manual_linking_disabled' } });
  expect((await connectProvider(google)).msg).toMatch(/couldn’t connect Google/);
});

test('a button that is only a preview never opens Google', async () => {
  expect((await startProviderSignIn({ provider: 'google', mode: 'preview' })).ok).toBe(false);
  expect(mockGoogle.configure).not.toHaveBeenCalled();
});
