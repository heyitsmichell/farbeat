/** "Confirm it's you": before connecting Google and before changing the email (QA-P2-335). */
import { createElement } from 'react';
import { BackHandler } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ChangeEmail from '../app/settings/change-email';
import SignInMethods from '../app/settings/sign-in-methods';
import { afterEmailSend, emailStep, failKind, isRecentProof } from '../src/lib/confirmCode';

const NOW = 1_800_000_000_000;
const jwt = (amr: unknown) => `x.${Buffer.from(JSON.stringify({ amr })).toString('base64url')}.y`;
const proof = (method: string, ago = 0, now = NOW) => jwt([{ method, timestamp: Math.floor(now / 1000) - ago }]);

const mockAuth = {
  getSession: jest.fn(), getUserIdentities: jest.fn(async () => ({ data: { identities: [] }, error: null })),
  signInWithOtp: jest.fn(), verifyOtp: jest.fn(), updateUser: jest.fn(),
};
const mockConnect = jest.fn(async (_o: unknown) => ({ ok: false, msg: null }));
const mockSession = { user: { email: 'sam@example.com', app_metadata: { provider: 'email' } } };
jest.mock('../src/lib/supabase', () => ({ supabase: { get auth() { return mockAuth; } } }));
jest.mock('../src/lib/authActions', () => ({ connectProvider: (o: unknown) => mockConnect(o) }));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({ session: mockSession }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ canGoBack: () => true, back: () => {}, replace: () => {}, push: () => {} }), useFocusEffect: () => {} }));
jest.mock('lucide-react-native', () => ({ ChevronRight: () => null, Mail: () => null }));
jest.mock('../src/ui', () => ({ Screen: 'Screen', Body: 'Body', Caption: 'Caption', Card: 'Card', H1: 'H1', PressableScale: 'Pressable' }));
jest.mock('../src/components/AuthBits', () => ({ AuthTitle: 'AuthTitle', AuthBody: 'AuthBody', BackButton: 'BackButton', NoteCard: 'NoteCard' }));
jest.mock('../src/components/AuthButtons', () => ({
  PrimaryPill: 'PrimaryPill', TextLink: 'TextLink', AppleLogo: () => null, GoogleG: () => null,
  currentProviders: () => [{ provider: 'google', mode: 'native' }],
}));
jest.mock('../src/components/DisconnectGoogleSheet', () => ({ DisconnectGoogleSheet: () => null }));
jest.mock('../src/components/OtpBoxes', () => ({ OtpBoxes: 'OtpBoxes' }));
jest.mock('../src/components/CaptchaGate', () => ({ CaptchaGate: () => null }));
jest.mock('../src/components/KeyboardAvoid', () => ({ KeyboardAvoid: 'KeyboardAvoid' }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {}, mode: 'light' }) }));
jest.mock('../src/i18n', () => ({ t: (k: string) => k, useT: () => (k: string) => k }));

describe('recent sign-in', () => {
  it.each([['otp', 0, true], ['password', 300, true], ['otp', 301, false], ['oauth', 0, false], ['magiclink', 0, false]] as const)('%s %i s ago -> %s', (m, ago, want) => {
    expect(isRecentProof(proof(m, ago), NOW)).toBe(want);
  });
  it('an unreadable token is not recent', () => {
    for (const bad of [undefined, null, '', 'abc', 'a.b.c', jwt('otp'), jwt(undefined)]) expect(isRecentProof(bad, NOW)).toBe(false);
  });
});

describe('decisions', () => {
  it('only the new address in the answer is success', () => {
    expect(emailStep('current', null, 'new@b.co')).toBe('next');
    expect(emailStep('current', ' NEW@b.co', 'new@b.co')).toBe('done');
    expect(emailStep('new', 'old@b.co', 'new@b.co')).toBe('fail');
    expect(emailStep('new', null, 'new@b.co')).toBe('fail');
  });
  it('a rate limit stays on the form unless codes for that address went out', () => {
    const rate = { status: 429 };
    expect(afterEmailSend(rate, 'new@b.co', null, false)).toBe('stay');
    expect(afterEmailSend(rate, 'new@b.co', 'other@b.co', false)).toBe('stay');
    expect(afterEmailSend(rate, 'new@b.co', 'new@b.co', false)).toBe('current');
    expect(afterEmailSend(rate, 'new@b.co', 'new@b.co', true)).toBe('new');
  });
  it('tells the failures apart', () => {
    expect(failKind({ name: 'AuthRetryableFetchError', status: 0, message: 'Network request failed' })).toBe('offline');
    expect(failKind({ code: 'otp_expired', status: 403, message: 'Token has expired or is invalid' })).toBe('wrong');
    expect(failKind({ status: 429 })).toBe('rate');
    expect(failKind({ status: 500, message: 'boom' })).toBe('other');
  });
});

let tree: ReactTestRenderer;
const all = (type: string) => tree.root.findAll((n) => (n.type as unknown) === type);
const one = (type: string) => all(type)[0];
const mount = async (screen: () => unknown) => { await act(async () => { tree = create(createElement(screen as never)); }); };
const type = async (digits: string) => { await act(async () => { one('OtpBoxes').props.onChange(digits); }); };
const later = () => { let done!: (v: unknown) => void; const p = new Promise((r) => { done = r; }); return { p, done }; };
const title = () => one('AuthTitle')?.props.children;
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockAuth.getSession.mockResolvedValue({ data: { session: { access_token: proof('oauth', 0, Date.now()), ...mockSession } } });
  mockAuth.signInWithOtp.mockResolvedValue({ error: null });
  mockAuth.updateUser.mockResolvedValue({ error: null });
});
afterEach(async () => { await act(async () => { tree?.unmount(); }); tree = undefined as never; jest.useRealTimers(); });

describe('connect Google', () => {
  const tap = async () => { await act(async () => { tree.root.findAll((n) => n.props.accessibilityLabel === 'settings.signInMethods.connectA11y')[0]!.props.onPress(); }); };

  it('goes straight to Google after a recent email code', async () => {
    mockAuth.getSession.mockResolvedValue({ data: { session: { access_token: proof('otp', 0, Date.now()), ...mockSession } } });
    await mount(SignInMethods); await tap();
    expect(mockConnect).toHaveBeenCalledTimes(1);
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('sends a code, then opens Google once', async () => {
    await mount(SignInMethods); await tap();
    expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({ email: 'sam@example.com', options: { shouldCreateUser: false } });
    expect(mockConnect).not.toHaveBeenCalled();
    const check = later();
    mockAuth.verifyOtp.mockReturnValue(check.p);
    await type('123456');
    await act(async () => { one('PrimaryPill')?.props.onPress(); });
    await act(async () => { check.done({ error: null }); });
    expect(mockAuth.verifyOtp).toHaveBeenCalledTimes(1);
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({ email: 'sam@example.com', token: '123456', type: 'email' });
    expect(mockConnect).toHaveBeenCalledTimes(1);
    expect(all('OtpBoxes')).toHaveLength(0);
  });

  it.each(['the button', 'the Android back key'])('Back with %s during a check never opens Google', async (how) => {
    const back = jest.spyOn(BackHandler, 'addEventListener');
    await mount(SignInMethods); await tap();
    const check = later();
    mockAuth.verifyOtp.mockReturnValue(check.p);
    await type('123456');
    await act(async () => { if (how === 'the button') one('BackButton')!.props.onPress(); else (back.mock.lastCall![1] as () => void)(); });
    await act(async () => { check.done({ error: null }); });
    expect(mockConnect).not.toHaveBeenCalled();
    back.mockRestore();
  });
});

describe('change email', () => {
  const answer = (email?: string) => ({ data: { user: email ? { email } : null, session: null }, error: null });
  const start = async () => {
    await mount(ChangeEmail);
    await act(async () => { tree.root.findAll((n) => n.props.accessibilityLabel === 'settings.changeEmail.inputA11y')[0]!.props.onChangeText('new@b.co'); });
    await act(async () => { one('PrimaryPill')!.props.onPress(); });
  };

  it('needs both codes, each for its own address', async () => {
    await start();
    expect(title()).toBe('settings.confirm.title');
    mockAuth.verifyOtp.mockResolvedValueOnce(answer());
    await type('111111');
    expect(title()).toBe('settings.confirm.newTitle');
    mockAuth.verifyOtp.mockResolvedValueOnce(answer('New@B.co'));
    await type('222222');
    expect(title()).toBe('settings.changeEmail.allSet');
    expect(mockAuth.verifyOtp.mock.calls.map((c) => [c[0].email, c[0].token, c[0].type])).toEqual([
      ['sam@example.com', '111111', 'email_change'], ['new@b.co', '222222', 'email_change'],
    ]);
  });

  it.each([undefined, 'sam@example.com'])('no error with the email still %s is not success', async (email) => {
    await start();
    mockAuth.verifyOtp.mockResolvedValue(answer(email));
    await type('111111');
    await type('222222');
    expect(title()).toBe('settings.confirm.newTitle');
    expect(one('OtpBoxes')!.props.code).toBe('');
  });

  it('resending starts over at the first code with empty boxes', async () => {
    await start();
    mockAuth.verifyOtp.mockResolvedValueOnce(answer());
    await type('111111');
    for (let i = 0; i < 60; i++) await act(async () => { jest.advanceTimersByTime(1000); });
    await type('22');
    await act(async () => { tree.root.findAll((n) => n.props.label === 'settings.confirm.resendBoth')[0]!.props.onPress(); });
    expect(title()).toBe('settings.confirm.title');
    expect(one('OtpBoxes')!.props.code).toBe('');
    expect(mockAuth.updateUser).toHaveBeenCalledTimes(2);
  });

  it('a rate limit on the first send stays on the form', async () => {
    mockAuth.updateUser.mockResolvedValue({ error: { status: 429 } });
    await start();
    expect(all('OtpBoxes')).toHaveLength(0);
    expect(title()).toBe('settings.changeEmail.title');
  });

  it('an answer after Back changes nothing', async () => {
    await start();
    const check = later();
    mockAuth.verifyOtp.mockReturnValue(check.p);
    await type('111111');
    await act(async () => { one('BackButton')!.props.onPress(); });
    await act(async () => { check.done(answer('new@b.co')); });
    expect(title()).toBe('settings.changeEmail.title');
  });
});
