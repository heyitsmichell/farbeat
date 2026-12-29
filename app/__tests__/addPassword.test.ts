/** Adding a password when Google is the only way in: the row, the proof, the page mode, and the refresh after disconnect. */
import { createElement } from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import SignInMethods from '../app/settings/sign-in-methods';
import ChangePassword from '../app/settings/change-password';
import { disconnectGoogle } from '../src/lib/authActions';
import { takePasswordAdded } from '../src/lib/passwordLogic';

const jwt = (method: string, ago = 0) => `x.${Buffer.from(JSON.stringify({ amr: [{ method, timestamp: Math.floor(Date.now() / 1000) - ago }] })).toString('base64url')}.y`;
const mockAuth = {
  getSession: jest.fn(), getUserIdentities: jest.fn(), signInWithOtp: jest.fn(), verifyOtp: jest.fn(), updateUser: jest.fn(),
  signOut: jest.fn(), signInWithPassword: jest.fn(), unlinkIdentity: jest.fn(), refreshSession: jest.fn(),
};
const mockRpc = jest.fn();
const mockConnect = jest.fn(async (_o: unknown) => ({ ok: false, msg: null }));
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true };
let mockParams: { mode?: string } = {};
let mockFocus: () => void = () => {};
const mockSession = { user: { email: 'sam@gmail.com' } };
jest.mock('../src/lib/supabase', () => ({ supabase: { get auth() { return mockAuth; }, rpc: (n: string) => mockRpc(n) } }));
jest.mock('../src/lib/authActions', () => ({ ...jest.requireActual('../src/lib/authActions'), connectProvider: (o: unknown) => mockConnect(o) }));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({ session: mockSession }), useMyCouple: () => ({ data: undefined }) }));
jest.mock('react-native-nitro-google-signin', () => ({ GoogleOneTapSignIn: { signOut: jest.fn() } }));
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, getBoolean: () => undefined, getNumber: () => undefined, set: () => {}, remove: () => {}, addOnValueChangedListener: () => ({ remove: () => {} }) }) }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter, useLocalSearchParams: () => mockParams,
  useFocusEffect: (run: () => void) => { mockFocus = run; require('react').useEffect(run, []); },
}));
jest.mock('lucide-react-native', () => ({ ChevronRight: () => null, Mail: () => null }));
jest.mock('../src/ui', () => ({ Screen: 'Screen', Body: 'Body', Caption: 'Caption', Card: 'Card', H1: 'H1', PressableScale: 'Pressable' }));
jest.mock('../src/components/AuthBits', () => ({ AuthTitle: 'AuthTitle', AuthBody: 'AuthBody', BackButton: 'BackButton', NoteCard: 'NoteCard' }));
jest.mock('../src/components/AuthButtons', () => ({
  PrimaryPill: 'PrimaryPill', TextLink: 'TextLink', AppleLogo: () => null, GoogleG: () => null,
  currentProviders: () => [{ provider: 'google', mode: 'native' }],
}));
jest.mock('../src/components/DisconnectGoogleSheet', () => ({ DisconnectGoogleSheet: () => null }));
jest.mock('../src/components/OtpBoxes', () => ({ OtpBoxes: 'OtpBoxes' }));
jest.mock('../src/components/PasswordField', () => ({ PasswordField: 'PasswordField' }));
jest.mock('../src/components/CaptchaGate', () => ({ CaptchaGate: () => null }));
jest.mock('../src/components/KeyboardAvoid', () => ({ KeyboardAvoid: 'KeyboardAvoid' }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {}, mode: 'light' }) }));
jest.mock('../src/i18n', () => ({ t: (k: string) => k, useT: () => (k: string) => k }));

const goog = { provider: 'google', identity_data: { email: 'sam@gmail.com' } };
const mail = { provider: 'email', identity_data: { email: 'sam@gmail.com' } };
const apple = { provider: 'apple', identity_data: {} };
const has = (...identities: unknown[]) => ({ data: { identities }, error: null });
const PW = 'twelve letters';
const ADD = '/settings/change-password?mode=add';
const WAYS = '/settings/sign-in-methods';

let tree: ReactTestRenderer;
const all = (type: string) => tree.root.findAll((n) => (n.type as unknown) === type);
const one = (type: string) => all(type)[0];
const mount = async (screen: () => unknown) => { await act(async () => { tree = create(createElement(screen as never)); }); };
const row = (label: string) => all('Pressable').find((n) => n.props.accessibilityLabel === label);
const tap = async (label: string) => { await act(async () => { row(label)!.props.onPress(); }); };
const texts = () => tree.root.findAllByType(Text).map((n) => n.props.children);
const leads = () => all('AuthBody').flatMap((n) => [n.props.children].flat());
const rpcCalls = () => mockRpc.mock.calls.length;
const signedIn = (method: string, ago = 0) => mockAuth.getSession.mockResolvedValue({ data: { session: { access_token: jwt(method, ago), ...mockSession } } });

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  mockParams = {}; takePasswordAdded();
  mockConnect.mockResolvedValue({ ok: false, msg: null });
  mockAuth.getUserIdentities.mockResolvedValue(has(goog));
  mockAuth.signInWithOtp.mockResolvedValue({ error: null });
  mockAuth.verifyOtp.mockResolvedValue({ error: null });
  mockAuth.updateUser.mockResolvedValue({ error: null });
  mockAuth.signOut.mockResolvedValue({ error: null });
  mockAuth.refreshSession.mockResolvedValue({ error: null });
  mockRpc.mockResolvedValue({ data: false, error: null });
  signedIn('oauth');
});
afterEach(async () => { await act(async () => { tree?.unmount(); }); tree = undefined as never; jest.useRealTimers(); });

describe('Ways to sign in', () => {
  it.each([['Google alone', [goog], true], ['email and Google', [mail, goog], false], ['email alone', [mail], false], ['Apple alone', [apple], false], ['Apple and Google', [apple, goog], false]] as const)('row and note with %s', async (_n, ids, shown) => {
    mockAuth.getUserIdentities.mockResolvedValue(has(...ids));
    await mount(SignInMethods);
    expect(!!row('auth.password.addTitle')).toBe(shown);
    expect(all('NoteCard').some((n) => n.props.title === 'settings.signInMethods.onlyGoogleTitle')).toBe(shown);
    expect(rpcCalls()).toBe((ids as readonly unknown[]).includes(mail) ? 0 : 1);
  });

  it('a password without its email entry: added, then read once more', async () => {
    mockRpc.mockResolvedValue({ data: true, error: null });
    mockAuth.getUserIdentities.mockResolvedValueOnce(has(goog)).mockResolvedValue(has(goog, mail));
    await mount(SignInMethods);
    expect(mockRpc).toHaveBeenCalledWith('add_email_way');
    expect(mockAuth.getUserIdentities).toHaveBeenCalledTimes(2);
    expect(row('auth.password.changeTitle')).toBeDefined();
    expect(row('auth.password.addTitle')).toBeUndefined();
  });

  it('true but still no email entry: no loop', async () => {
    mockRpc.mockResolvedValue({ data: true, error: null });
    await mount(SignInMethods);
    expect(mockAuth.getUserIdentities).toHaveBeenCalledTimes(2);
    expect(rpcCalls()).toBe(1);
  });

  it.each([
    ['false', () => Promise.resolve({ data: false, error: null })],
    ['an error', () => Promise.resolve({ data: null, error: { message: 'no' } })],
    ['a throw', () => Promise.reject(new Error('boom'))],
  ])('%s: shows what is there', async (_n, answer) => {
    mockRpc.mockImplementation(answer);
    await mount(SignInMethods);
    expect(mockAuth.getUserIdentities).toHaveBeenCalledTimes(1);
    expect(row('auth.password.addTitle')).toBeDefined();
  });

  it('a recent proof goes straight to the password page', async () => {
    signedIn('otp');
    await mount(SignInMethods); await tap('auth.password.addTitle');
    expect(mockRouter.push).toHaveBeenCalledWith(ADD);
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('otherwise a code first, with the password sentence', async () => {
    await mount(SignInMethods); await tap('auth.password.addTitle');
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockAuth.signInWithOtp).toHaveBeenCalledTimes(1);
    expect(leads().join('')).toContain('settings.confirm.beforePassword');
    await act(async () => { one('OtpBoxes')!.props.onChange('123456'); });
    expect(mockRouter.push).toHaveBeenCalledWith(ADD);
    expect(mockConnect).not.toHaveBeenCalled();
  });

  it('connecting Google keeps its own sentence', async () => {
    mockAuth.getUserIdentities.mockResolvedValue(has(mail));
    await mount(SignInMethods); await tap('settings.signInMethods.connectA11y');
    expect(leads().join('')).toContain('settings.confirm.beforeGoogle');
  });

  it('back from a saved password: reloads and says so, once', async () => {
    mockParams = { mode: 'add' };
    signedIn('otp');
    await mount(ChangePassword);
    await act(async () => { one('PasswordField')!.props.onChangeText(PW); });
    await act(async () => { one('PrimaryPill')!.props.onPress(); });
    await act(async () => { tree.unmount(); });
    mockAuth.getUserIdentities.mockResolvedValue(has(goog, mail));
    await mount(SignInMethods);
    expect(texts()).toContain('auth.password.added');
    expect(row('auth.password.changeTitle')).toBeDefined();
    const reads = mockAuth.getUserIdentities.mock.calls.length;
    await act(async () => { mockFocus(); });
    expect(mockAuth.getUserIdentities).toHaveBeenCalledTimes(reads);
  });
});

describe('password page, add mode', () => {
  const open = async () => { mockParams = { mode: 'add' }; await mount(ChangePassword); };
  const save = async (pw = PW) => {
    await act(async () => { one('PasswordField')!.props.onChangeText(pw); });
    await act(async () => { one('PrimaryPill')!.props.onPress(); });
  };
  beforeEach(() => signedIn('otp'));

  it('has no current password and no forgot link', async () => {
    await open();
    expect(one('AuthTitle')!.props.children).toBe('auth.password.addTitle');
    expect(one('AuthBody')!.props.children).toBe('auth.password.addBody');
    expect(all('PasswordField').map((n) => n.props.label)).toEqual(['auth.password.addLabel']);
    expect(all('TextLink')).toHaveLength(0);
  });

  it('saves without the current password, adds the way, goes back', async () => {
    await open(); await save();
    expect(mockAuth.updateUser).toHaveBeenCalledWith({ password: PW });
    expect(mockAuth.signInWithPassword).not.toHaveBeenCalled();
    expect(mockAuth.signOut).toHaveBeenCalledWith({ scope: 'others' });
    expect(rpcCalls()).toBe(2);
    expect(mockRouter.dismissTo).toHaveBeenCalledWith(WAYS);
    expect(takePasswordAdded()).toBe(true);
  });

  it.each([
    ['an error', () => Promise.resolve({ data: null, error: { message: 'no' } })],
    ['a throw', () => Promise.reject(new Error('boom'))],
  ])('the last call gives %s: still added', async (_n, answer) => {
    await open();
    mockRpc.mockImplementation(answer);
    await save();
    expect(mockRouter.dismissTo).toHaveBeenCalledWith(WAYS);
    expect(takePasswordAdded()).toBe(true);
  });

  it('"same password" counts as added', async () => {
    mockAuth.updateUser.mockResolvedValue({ error: { code: 'same_password', status: 422, message: 'same' } });
    await open(); await save();
    expect(mockAuth.signOut).toHaveBeenCalledWith({ scope: 'others' });
    expect(takePasswordAdded()).toBe(true);
  });

  it.each([
    ['too short', 'short', null, 'auth.password.tooShort'],
    ['too long', 'a'.repeat(73), null, 'auth.password.tooLong'],
    ['leaked', PW, { code: 'weak_password', status: 422, message: 'pwned' }, 'auth.password.easyToGuess'],
  ])('%s', async (_n, pw, error, words) => {
    mockAuth.updateUser.mockResolvedValue({ error });
    await open(); await save(pw);
    expect(texts()).toContain(words);
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
  });

  const noForm = () => expect(all('PasswordField')).toHaveLength(0);
  const normal = () => expect(all('PasswordField').map((n) => n.props.label)).toEqual(['auth.password.currentLabel', 'auth.password.newLabel']);

  it('an account with an email way gets the normal page', async () => {
    mockAuth.getUserIdentities.mockResolvedValue(has(goog, mail));
    await open(); normal();
    expect(rpcCalls()).toBe(0);
  });
  it('a password that only lacked its entry gets the normal page', async () => {
    mockRpc.mockResolvedValue({ data: true, error: null });
    await open(); normal();
  });
  it.each([['no recent code', 'oauth', 0], ['an old code', 'otp', 301]] as const)('%s: back to Ways to sign in', async (_n, method, ago) => {
    signedIn(method, ago);
    await open(); noForm();
    expect(mockRouter.dismissTo).toHaveBeenCalledWith(WAYS);
    expect(rpcCalls()).toBe(0);
  });
  it.each([['Apple alone', [apple]], ['Apple and Google', [apple, goog]], ['nothing', []]])('%s: back to Ways to sign in', async (_n, ids) => {
    mockAuth.getUserIdentities.mockResolvedValue(has(...ids));
    await open(); noForm();
    expect(mockRouter.dismissTo).toHaveBeenCalledWith(WAYS);
  });
  it.each(['identities', 'add_email_way'])('%s fails: no form', async (what) => {
    if (what === 'identities') mockAuth.getUserIdentities.mockResolvedValue({ data: null, error: new Error('boom') });
    else mockRpc.mockResolvedValue({ data: null, error: new Error('boom') });
    await open(); noForm();
  });
  it('without the mode the page is the normal one and asks nothing', async () => {
    await mount(ChangePassword); normal();
    expect(mockAuth.getUserIdentities).not.toHaveBeenCalled();
  });
});

describe('after disconnecting Google', () => {
  let order: string[];
  beforeEach(() => {
    order = [];
    mockAuth.getUserIdentities.mockResolvedValue(has(mail, goog));
    mockAuth.signOut.mockImplementation(async () => { order.push('signOut'); return { error: null }; });
    mockAuth.unlinkIdentity.mockImplementation(async () => { order.push('unlink'); return { error: null }; });
    mockAuth.refreshSession.mockImplementation(async () => { order.push('refresh'); return { error: null }; });
  });
  it('refreshes the session last', async () => {
    expect(await disconnectGoogle()).toEqual({ result: 'ok' });
    expect(order).toEqual(['signOut', 'unlink', 'signOut', 'refresh']);
  });
  it.each([
    ['an error', () => Promise.resolve({ error: { status: 500 } })],
    ['a throw', () => Promise.reject(new Error('boom'))],
  ])('a refresh with %s is ignored', async (_n, answer) => {
    mockAuth.refreshSession.mockImplementation(answer);
    expect(await disconnectGoogle()).toEqual({ result: 'ok' });
  });
  it('does not refresh when unlinking failed', async () => {
    mockAuth.unlinkIdentity.mockResolvedValue({ error: { status: 500 } });
    await disconnectGoogle();
    expect(mockAuth.refreshSession).not.toHaveBeenCalled();
  });
});
