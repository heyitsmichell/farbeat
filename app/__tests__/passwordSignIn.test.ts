/** Email with a password: rules, error mapping, the gate hold, the exact Supabase calls, and the two email page modes. */
const mockAuth = {
  signUp: jest.fn(), resend: jest.fn(), resetPasswordForEmail: jest.fn(), verifyOtp: jest.fn(), updateUser: jest.fn(),
  signOut: jest.fn(), signInWithPassword: jest.fn(),
};
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
let mockParams: Record<string, string> = {};
jest.mock('../src/lib/supabase', () => ({ supabase: { get auth() { return mockAuth; } } }));
jest.mock('../src/lib/mmkv', () => ({ prefs: { getString: jest.fn(), set: jest.fn(), getBool: jest.fn(), remove: jest.fn() }, storage: {} }));
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockParams, useFocusEffect: () => {} }));
jest.mock('lucide-react-native', () => ({ Eye: () => null, EyeOff: () => null, Mail: () => null, ChevronLeft: () => null }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ mode: 'light', c: { text: '#222', textMuted: '#555', border: '#ddd', surface: '#fff', primary: '#c25', link: '#25c', danger: '#a00', onPrimary: '#fff', edgeRose: '#ecd' } }) }));
jest.mock('../src/components/KeyboardAvoid', () => ({ KeyboardAvoid: ({ children }: { children: unknown }) => children }));
jest.mock('../src/components/CaptchaGate', () => {
  const React = require('react');
  return { CaptchaGate: React.forwardRef((_: unknown, ref: unknown) => { React.useImperativeHandle(ref, () => ({ getToken: async () => 'tok' })); return null; }) };
});
jest.mock('../src/ui', () => {
  const React = require('react');
  const { Pressable, View } = require('react-native');
  return {
    Screen: ({ children }: any) => React.createElement(View, null, children),
    IconButton: () => null,
    PressableScale: ({ children, onPress, accessibilityLabel, disabled }: any) => React.createElement(Pressable, { accessibilityLabel, onPress, disabled }, children),
  };
});

import { createElement } from 'react';
import { TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { onlineManager } from '@tanstack/react-query';
import { MAX_PASSWORD_BYTES, passwordErrorKind, passwordProblem, utf8Length } from '../src/lib/passwordLogic';
import { clearPendingPassword, isGateHeld, pendingPasswordFor, releaseGate, setPendingPassword } from '../src/lib/recoveryHold';
import {
  RATE_LIMIT_MSG, changePassword, codePurpose, forgetSentCode, hasLiveCode, saveNewPassword, secondsLeft, sendCode, signUpWithPassword, verifyEmailCode,
} from '../src/lib/otpFlow';
import { decideRoute, type GateInput } from '../src/gate';
import EmailEntry from '../app/(onboarding)/email';

const ok = { data: {}, error: null };
const fail = (code: string, message = code, status = 400) => ({ data: {}, error: { code, message, status } });
const PW = 'twelve letters';

beforeEach(() => {
  jest.clearAllMocks();
  Object.values(mockAuth).forEach((f) => f.mockResolvedValue(ok));
  forgetSentCode(); clearPendingPassword(); releaseGate(); mockParams = {};
});

describe('password rules', () => {
  it('needs 12 characters and at most 72 bytes, without trimming', () => {
    expect(passwordProblem('a'.repeat(11))).toBe('short');
    expect(passwordProblem(' '.repeat(12))).toBeNull();
    expect(passwordProblem('a'.repeat(MAX_PASSWORD_BYTES))).toBeNull();
    expect(passwordProblem('a'.repeat(73))).toBe('long');
    expect(utf8Length('é€😀')).toBe(2 + 3 + 4);
    expect(passwordProblem('é'.repeat(37))).toBe('long');
  });
  it('maps server errors', () => {
    const k = (code: string, message = '') => passwordErrorKind({ code, message });
    expect(k('invalid_credentials')).toBe('wrong_login');
    expect(k('email_not_confirmed')).toBe('not_confirmed');
    expect(k('user_already_exists')).toBe('exists');
    expect(k('email_exists')).toBe('exists');
    expect(k('same_password')).toBe('same');
    expect(k('current_password_invalid')).toBe('current_wrong');
    expect(k('current_password_required')).toBe('current_wrong');
    expect(k('validation_failed', 'Password cannot be longer than 72 characters')).toBe('long');
    expect(passwordErrorKind({ code: 'weak_password' }, PW)).toBe('weak');
    expect(passwordErrorKind({ code: 'weak_password' }, 'short')).toBe('short');
    expect(passwordErrorKind({ status: 429 })).toBe('rate');
    expect(passwordErrorKind(null)).toBe('other');
  });
});

describe('the typed password', () => {
  it('is kept for its own address only and can be cleared', () => {
    setPendingPassword(' Sam@Example.com ', PW);
    expect(pendingPasswordFor('sam@example.com')).toBe(PW);
    expect(pendingPasswordFor('other@example.com')).toBeNull();
    clearPendingPassword();
    expect(pendingPasswordFor('sam@example.com')).toBeNull();
  });
});

describe('codes and purposes', () => {
  it('reads the purpose, sign-up unless recovery', () => {
    expect(codePurpose('recovery')).toBe('recovery');
    expect(codePurpose(undefined)).toBe('signup');
    expect(codePurpose('email')).toBe('signup');
  });
  it('sign-up, resend and recovery calls, each starting the cooldown', async () => {
    await signUpWithPassword(' a@b.co ', ` ${PW} `, 'tok');
    expect(mockAuth.signUp).toHaveBeenCalledWith({ email: 'a@b.co', password: ` ${PW} `, options: { captchaToken: 'tok' } });
    expect(secondsLeft()).toBeGreaterThan(55);
    await sendCode('signup', 'a@b.co', 'tok');
    expect(mockAuth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'a@b.co', options: { captchaToken: 'tok' } });
    await sendCode('recovery', 'a@b.co', 'tok');
    expect(mockAuth.resetPasswordForEmail).toHaveBeenCalledWith('a@b.co', { captchaToken: 'tok' });
    expect(hasLiveCode('a@b.co', 'recovery')).toBe(true);
  });
  it.each(['user_already_exists', 'email_exists'])('%s looks exactly like a new sign-up', async (code) => {
    mockAuth.signUp.mockResolvedValue(fail(code, 'User already registered', 422));
    expect(await signUpWithPassword('a@b.co', PW)).toEqual({ proceed: true, error: null });
    expect(hasLiveCode('a@b.co', 'signup')).toBe(true);
    expect(secondsLeft()).toBeGreaterThan(55);
  });
  it('a rate limit goes on only with a usable code for the same purpose, a weak password never', async () => {
    mockAuth.signUp.mockResolvedValue(fail('over_email_send_rate_limit', 'rate limit', 429));
    expect(await signUpWithPassword('a@b.co', PW)).toMatchObject({ proceed: false, error: RATE_LIMIT_MSG });
    mockAuth.signUp.mockResolvedValue(ok);
    await signUpWithPassword('a@b.co', PW);
    mockAuth.resetPasswordForEmail.mockResolvedValue(fail('over_email_send_rate_limit', 'rate limit', 429));
    expect(await sendCode('recovery', 'a@b.co')).toMatchObject({ proceed: false, error: RATE_LIMIT_MSG });
    expect(hasLiveCode('a@b.co', 'signup')).toBe(true);
    mockAuth.signUp.mockResolvedValue(fail('over_email_send_rate_limit', 'rate limit', 429));
    expect(await signUpWithPassword('a@b.co', PW)).toMatchObject({ proceed: true, error: RATE_LIMIT_MSG });
    forgetSentCode();
    mockAuth.signUp.mockResolvedValue(fail('weak_password', 'weak', 422));
    expect(await signUpWithPassword('a@b.co', PW)).toMatchObject({ proceed: false, kind: 'weak' });
    expect(hasLiveCode('a@b.co', 'signup')).toBe(false);
  });
});

describe('verifying a code', () => {
  it('sign-up: holds before the call, sets the typed password again, then lets the person in', async () => {
    const online = jest.spyOn(onlineManager, 'setOnline');
    mockAuth.verifyOtp.mockImplementation(async () => { expect(isGateHeld()).toBe(true); return ok; });
    mockAuth.updateUser.mockResolvedValue(fail('same_password', 'same', 422));
    setPendingPassword('a@b.co', PW);
    expect(await verifyEmailCode('signup', 'a@b.co', '123456')).toEqual({ error: null, next: 'app' });
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({ email: 'a@b.co', token: '123456', type: 'signup' });
    expect(mockAuth.updateUser).toHaveBeenCalledWith({ password: PW });
    expect(online).toHaveBeenCalledWith(true);
    expect(isGateHeld()).toBe(false);
    expect(pendingPasswordFor('a@b.co')).toBeNull();
    online.mockRestore();
  });
  it.each([
    ['an error answer', () => mockAuth.updateUser.mockResolvedValue(fail('unexpected_failure', 'x', 500))],
    ['no network', () => mockAuth.updateUser.mockRejectedValue(new Error('Network request failed'))],
  ])('sign-up: %s when setting the password keeps the gate and asks for a new one', async (_, arrange) => {
    arrange();
    setPendingPassword('a@b.co', PW);
    expect(await verifyEmailCode('signup', 'a@b.co', '123456')).toEqual({ error: null, next: 'new-password' });
    expect(isGateHeld()).toBe(true);
    expect(pendingPasswordFor('a@b.co')).toBeNull();
  });
  it('sign-up without the password in memory asks for a new one', async () => {
    expect(await verifyEmailCode('signup', 'a@b.co', '123456')).toEqual({ error: null, next: 'new-password' });
    expect(mockAuth.updateUser).not.toHaveBeenCalled();
    expect(isGateHeld()).toBe(true);
  });
  it('recovery: holds the gate; a wrong code releases it', async () => {
    expect(await verifyEmailCode('recovery', 'a@b.co', '123456')).toEqual({ error: null, next: 'new-password' });
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({ email: 'a@b.co', token: '123456', type: 'recovery' });
    expect(isGateHeld()).toBe(true);
    releaseGate();
    mockAuth.verifyOtp.mockResolvedValue(fail('otp_expired'));
    expect((await verifyEmailCode('recovery', 'a@b.co', '000000')).error).toBeTruthy();
    expect(isGateHeld()).toBe(false);
    mockAuth.verifyOtp.mockRejectedValue(new Error('boom'));
    await expect(verifyEmailCode('recovery', 'a@b.co', '000000')).rejects.toThrow('boom');
    expect(isGateHeld()).toBe(false);
  });
});

describe('saving a password', () => {
  it('new password: signs out the other phones (failure ignored), same_password counts, then releases', async () => {
    await verifyEmailCode('recovery', 'a@b.co', '123456');
    mockAuth.updateUser.mockResolvedValue(fail('same_password', 'same', 422));
    mockAuth.signOut.mockRejectedValue(new Error('offline'));
    expect(await saveNewPassword(PW)).toEqual({ error: null });
    expect(mockAuth.signOut).toHaveBeenCalledWith({ scope: 'others' });
    expect(isGateHeld()).toBe(false);
  });
  it('new password: another error keeps the gate', async () => {
    await verifyEmailCode('recovery', 'a@b.co', '123456');
    mockAuth.updateUser.mockResolvedValue(fail('weak_password', 'weak', 422));
    expect((await saveNewPassword(PW)).error).toBeTruthy();
    expect(mockAuth.signOut).not.toHaveBeenCalled();
    expect(isGateHeld()).toBe(true);
  });
  it('change: sends the current password, or none after a code', async () => {
    const now = { email: 'sam@example.com', password: 'old one here' };
    await changePassword(PW, now);
    expect(mockAuth.signInWithPassword).toHaveBeenCalledWith(expect.objectContaining(now));
    expect(mockAuth.updateUser).toHaveBeenLastCalledWith({ password: PW, current_password: 'old one here' });
    expect(mockAuth.signOut).toHaveBeenCalledWith({ scope: 'others' });
    mockAuth.signInWithPassword.mockClear();
    await changePassword(PW);
    expect(mockAuth.signInWithPassword).not.toHaveBeenCalled();
    expect(mockAuth.updateUser).toHaveBeenLastCalledWith({ password: PW });
    mockAuth.signOut.mockClear();
    mockAuth.updateUser.mockResolvedValue(fail('current_password_invalid'));
    expect((await changePassword(PW, now)).error).toBeTruthy();
    // The server does not check it for a session that began with a code: a wrong one must stop before the save.
    mockAuth.updateUser.mockClear();
    mockAuth.signInWithPassword.mockResolvedValue(fail('invalid_credentials'));
    expect((await changePassword(PW, now)).error?.code).toBe('current_password_invalid');
    expect(mockAuth.updateUser).not.toHaveBeenCalled();
    expect(mockAuth.signOut).not.toHaveBeenCalled();
  });
});

describe('gate', () => {
  const g: GateInput = { loading: false, signedIn: false, profileReady: true, needsProfile: false, coupleReady: true, coupleActive: false, segments: [], seenWelcome: true, pendingInvite: null };
  it('lets a signed-out person on forgot password, not on new password', () => {
    expect(decideRoute({ ...g, segments: ['(onboarding)', 'forgot-password'] })).toBeNull();
    expect(decideRoute({ ...g, segments: ['(onboarding)', 'new-password'] })).toBe('/(onboarding)/log-in');
  });
  it('moves on from new password once signed in', () => {
    expect(decideRoute({ ...g, signedIn: true, segments: ['(onboarding)', 'new-password'] })).toBe('/(onboarding)/pair');
    expect(decideRoute({ ...g, signedIn: true, coupleActive: true, segments: ['(onboarding)', 'new-password'] })).toBe('/(tabs)');
  });
});

describe('email page', () => {
  let tree: ReactTestRenderer;
  afterEach(async () => { await act(async () => { tree.unmount(); }); });
  const show = async (mode: string) => { mockParams = { mode }; await act(async () => { tree = create(createElement(EmailEntry)); }); };
  const text = () => JSON.stringify(tree.toJSON());
  const inputs = () => tree.root.findAllByType(TextInput);
  const type = (i: number, v: string) => act(async () => { inputs()[i].props.onChangeText(v); });
  const press = (label: string) => act(async () => { tree.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0].props.onPress(); });
  const link = (label: string) => act(async () => { tree.root.findAll((n) => n.props.accessibilityRole === 'link' && n.props.children === label)[0].props.onPress(); });

  it('sign-up: says too short only after the button, then signs up and goes to the code page', async () => {
    await show('sign-up');
    expect(text()).toContain('Create your account');
    expect(text()).toContain('At least 12 characters. A few random words work well.');
    expect(inputs()[1].props).toMatchObject({ secureTextEntry: true, textContentType: 'newPassword', autoComplete: 'new-password', passwordRules: 'minlength: 12;' });
    await type(0, 'a@b.co');
    await type(1, 'short');
    expect(text()).not.toContain('That’s a bit short');
    await press('Create account');
    expect(text()).toContain('That’s a bit short. Use at least 12 characters.');
    expect(mockAuth.signUp).not.toHaveBeenCalled();
    await type(1, PW);
    expect(text()).not.toContain('That’s a bit short');
    await press('Show password');
    expect(inputs()[1].props.secureTextEntry).toBe(false);
    await press('Create account');
    expect(mockAuth.signUp).toHaveBeenCalledWith({ email: 'a@b.co', password: PW, options: { captchaToken: 'tok' } });
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/(onboarding)/code', params: { email: 'a@b.co', purpose: 'signup' } });
    expect(JSON.stringify(mockRouter.push.mock.calls)).not.toContain(PW);
    expect(pendingPasswordFor('a@b.co')).toBe(PW);
    await link('Log in');
    expect(pendingPasswordFor('a@b.co')).toBeNull();
    expect(text()).toContain('Good to see you again.');
    expect(inputs()[0].props.value).toBe('a@b.co');
  });

  it('log-in: one message for wrong email or password, forgot goes on with the email', async () => {
    mockAuth.signInWithPassword.mockResolvedValue(fail('invalid_credentials'));
    await show('log-in');
    expect(text()).toContain('Log in with email');
    expect(inputs()[1].props).toMatchObject({ textContentType: 'password', autoComplete: 'current-password' });
    await type(0, 'a@b.co');
    await type(1, 'x');
    await press('Log in');
    expect(mockAuth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.co', password: 'x', options: { captchaToken: 'tok' } });
    expect(text()).toContain('That email and password don’t match. Try again, or choose a new password.');
    await press('Forgot your password?');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/(onboarding)/forgot-password', params: { email: 'a@b.co' } });
  });

  it('log-in: an unconfirmed address gets a new sign-up code', async () => {
    mockAuth.signInWithPassword.mockResolvedValue(fail('email_not_confirmed'));
    await show('log-in');
    await type(0, 'a@b.co');
    await type(1, PW);
    await press('Log in');
    expect(mockAuth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'a@b.co', options: { captchaToken: 'tok' } });
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/(onboarding)/code', params: { email: 'a@b.co', purpose: 'signup' } });
    expect(pendingPasswordFor('a@b.co')).toBe(PW);
  });
});
