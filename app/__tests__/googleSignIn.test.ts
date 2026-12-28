import { createHash } from 'crypto';
import { connectProvider, startProviderSignIn } from '../src/lib/authActions';
import { GOOGLE_WEB_CLIENT_ID, googleProblem } from '../src/lib/authProviders';

const mockGoogle = { configure: jest.fn(), checkPlayServices: jest.fn(), presentExplicitSignIn: jest.fn(), signOut: jest.fn() };
const mockAuth = { signInWithIdToken: jest.fn(), linkIdentity: jest.fn() };
const mockRpc = jest.fn();
jest.mock('react-native-nitro-google-signin', () => ({ GoogleOneTapSignIn: mockGoogle }));
jest.mock('../src/lib/supabase', () => ({ supabase: { get auth() { return mockAuth; }, get rpc() { return mockRpc; } } }));
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, getBoolean: () => undefined, getNumber: () => undefined, set: () => {}, remove: () => {}, addOnValueChangedListener: () => ({ remove: () => {} }) }) }));
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('crypto').randomUUID(),
  CryptoDigestAlgorithm: { SHA256: 'sha256' },
  digestStringAsync: async (a: string, s: string) => jest.requireActual('crypto').createHash(a).update(s).digest('hex'),
}));

const idToken = (claims: unknown) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
const TOKEN = idToken({ sub: '1234567890' });
const google = { provider: 'google', mode: 'on' } as const;
beforeEach(() => {
  jest.resetAllMocks();
  mockGoogle.checkPlayServices.mockResolvedValue(undefined);
  mockGoogle.signOut.mockResolvedValue(undefined);
  mockGoogle.presentExplicitSignIn.mockResolvedValue({ type: 'success', data: { idToken: TOKEN } });
  mockAuth.signInWithIdToken.mockResolvedValue({ error: null });
  mockAuth.linkIdentity.mockResolvedValue({ error: null });
  mockRpc.mockResolvedValue({ error: null });
});

test('signs in: Google gets the hashed nonce, our server the raw one, and the phone forgets the Google details', async () => {
  expect(await startProviderSignIn(google)).toEqual({ ok: true, msg: null });
  const asked = mockGoogle.configure.mock.calls[0][0];
  const sent = mockAuth.signInWithIdToken.mock.calls[0][0];
  expect(asked.webClientId).toBe(GOOGLE_WEB_CLIENT_ID);
  expect(sent).toMatchObject({ provider: 'google', token: TOKEN });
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

test('connecting asks for a permit for that Google account, after the picker and before the link', async () => {
  await connectProvider(google);
  expect(mockRpc.mock.calls).toEqual([['allow_link', { p_provider: 'google', p_provider_id: '1234567890' }]]);
  const [picked] = mockGoogle.presentExplicitSignIn.mock.invocationCallOrder;
  const [asked] = mockRpc.mock.invocationCallOrder;
  const [linked] = mockAuth.linkIdentity.mock.invocationCallOrder;
  expect(picked!).toBeLessThan(asked!);
  expect(asked!).toBeLessThan(linked!);
});

test('a token with - and _ in its payload is read', async () => {
  const token = idToken({ n: '>>>???', sub: '42' });
  expect(token.split('.')[1]).toMatch(/-.*_|_.*-/);
  mockGoogle.presentExplicitSignIn.mockResolvedValue({ type: 'success', data: { idToken: token } });
  expect((await connectProvider(google)).ok).toBe(true);
  expect(mockRpc.mock.calls[0]![1].p_provider_id).toBe('42');
});

test.each([
  ['the permit is refused', () => mockRpc.mockResolvedValue({ error: { message: 'no' } })],
  ['the permit call throws', () => mockRpc.mockRejectedValue(new Error('Network request failed'))],
  ...['tok', 'a.b.c', idToken({}), idToken({ sub: 7 }), idToken(null)].map((bad) => [`the token is ${bad}`, () => mockGoogle.presentExplicitSignIn.mockResolvedValue({ type: 'success', data: { idToken: bad } })] as const),
] as const)('%s: nothing is linked', async (_n, arrange) => {
  arrange();
  const r = await connectProvider(google);
  expect(r.ok).toBe(false);
  expect(r.msg).toMatch(/couldn’t connect Google/);
  expect(mockAuth.linkIdentity).not.toHaveBeenCalled();
});

test('signing in never asks for a permit', async () => {
  await startProviderSignIn(google);
  expect(mockRpc).not.toHaveBeenCalled();
});

test('a button that is only a preview never opens Google', async () => {
  expect((await startProviderSignIn({ provider: 'google', mode: 'preview' })).ok).toBe(false);
  expect(mockGoogle.configure).not.toHaveBeenCalled();
});
