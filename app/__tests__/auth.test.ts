import { availableProviders, needsNewOrPaired, sanitizeCode, decideAuthLanding } from '../src/lib/authProviders';
import { decideRoute, linkAfterGate, showCoupleError, type GateInput } from '../src/gate';
import { isFullEmail, otpErrorKind, otpErrorCopy, OTP_INVALID_MSG, OTP_EXPIRED_MSG } from '../src/lib/authCopy';
import { formatExpiry, expiryLine } from '../src/lib/inviteFormat';
import { vaultTags } from '../src/lib/vaultTags';
import { offlineBody, waitingLine } from '../src/lib/offline';
import { confirmDelete, sendDeleteCode, functionErrorCode, COPY, type DeleteDeps } from '../src/lib/deleteAccountFlow';

describe('availableProviders', () => {
  it('ios: apple first, then google, only when set', () => {
    expect(availableProviders('ios', { EXPO_PUBLIC_AUTH_APPLE: 'on', EXPO_PUBLIC_AUTH_GOOGLE: 'on' })).toEqual([{ provider: 'apple', mode: 'on' }, { provider: 'google', mode: 'on' }]);
    expect(availableProviders('ios', { EXPO_PUBLIC_AUTH_GOOGLE: 'preview' })).toEqual([]); // 4.8: never Google without Apple
    expect(availableProviders('ios', { EXPO_PUBLIC_AUTH_APPLE: 'on' })).toEqual([{ provider: 'apple', mode: 'on' }]);
    expect(availableProviders('ios', {})).toEqual([]);
    expect(availableProviders('ios', { EXPO_PUBLIC_AUTH_APPLE: '', EXPO_PUBLIC_AUTH_GOOGLE: '' })).toEqual([]);
  });
  it('android never shows apple', () => {
    expect(availableProviders('android', { EXPO_PUBLIC_AUTH_APPLE: 'on', EXPO_PUBLIC_AUTH_GOOGLE: 'on' })).toEqual([{ provider: 'google', mode: 'on' }]);
    expect(availableProviders('android', { EXPO_PUBLIC_AUTH_APPLE: 'on' })).toEqual([]);
  });
  it('dev default: android google preview when env unset, not when explicitly empty or in prod', () => {
    expect(availableProviders('android', {}, true)).toEqual([{ provider: 'google', mode: 'preview' }]);
    expect(availableProviders('android', { EXPO_PUBLIC_AUTH_GOOGLE: '' }, true)).toEqual([]);
    expect(availableProviders('android', {}, false)).toEqual([]);
    expect(availableProviders('ios', {}, true)).toEqual([]);
  });
});

describe('needsNewOrPaired', () => {
  const ok = { email: 'abc@privaterelay.appleid.com', hasCouple: false, profileNew: true };
  it('relay + no couple + new profile', () => expect(needsNewOrPaired(ok)).toBe(true));
  it('otherwise false', () => {
    expect(needsNewOrPaired({ ...ok, email: 'sam@gmail.com' })).toBe(false);
    expect(needsNewOrPaired({ ...ok, email: null })).toBe(false);
    expect(needsNewOrPaired({ ...ok, hasCouple: true })).toBe(false);
    expect(needsNewOrPaired({ ...ok, profileNew: false })).toBe(false);
  });
});

describe('sanitizeCode', () => {
  it('digits only, max 6', () => {
    expect(sanitizeCode('123 456')).toBe('123456');
    expect(sanitizeCode('12a-3')).toBe('123');
    expect(sanitizeCode('1234567890')).toBe('123456');
    expect(sanitizeCode('')).toBe('');
  });
});

describe('welcome routing', () => {
  it('landing', () => {
    expect(decideAuthLanding(false)).toBe('/(onboarding)/welcome');
    expect(decideAuthLanding(true)).toBe('/(onboarding)/log-in');
  });
  const base: GateInput = { loading: false, signedIn: true, profileReady: true, needsProfile: true, coupleReady: true, coupleActive: false, segments: ['(onboarding)', 'log-in'] };
  it('new-or-paired gate', () => {
    expect(decideRoute({ ...base, askNewOrPaired: true })).toBe('/(onboarding)/new-or-paired');
    expect(decideRoute({ ...base, askNewOrPaired: true, segments: ['(onboarding)', 'new-or-paired'] })).toBeNull();
    expect(decideRoute({ ...base, askNewOrPaired: false, segments: ['(onboarding)', 'new-or-paired'] })).toBe('/(onboarding)/about-you');
  });
});

test('isFullEmail needs a dot after the @', () => {
  expect(isFullEmail('sam@example.com')).toBe(true);
  expect(isFullEmail(' sam@example.com ')).toBe(true);
  expect(isFullEmail('sam@gmail')).toBe(false);
  expect(isFullEmail('sam.wrong@farbeat')).toBe(false);
  expect(isFullEmail('bad')).toBe(false);
  expect(isFullEmail('a b@c.de')).toBe(false);
  expect(isFullEmail('sam@.com')).toBe(false);
});

test('otp error mapping', () => {
  expect(otpErrorKind({ code: 'otp_expired', message: 'Token has expired or is invalid' })).toBe('invalid');
  expect(otpErrorKind({ code: 'otp_expired', message: 'OTP has expired' })).toBe('expired');
  expect(otpErrorKind({ message: 'Invalid OTP' })).toBe('invalid');
  expect(otpErrorKind({ status: 429, message: 'x' })).toBe('rate');
  expect(otpErrorKind({ message: 'boom' })).toBe('other');
  expect(otpErrorKind(null)).toBe('other');
  expect(otpErrorCopy('invalid', 'f')).toBe(OTP_INVALID_MSG);
  expect(otpErrorCopy('expired', 'f')).toBe(OTP_EXPIRED_MSG);
  expect(otpErrorCopy('other', 'f')).toBe('f');
});

test('expiry is human', () => {
  const now = new Date(2026, 10, 27, 12, 0, 0);
  const tomorrow = new Date(2026, 10, 28, 12, 52, 31).toISOString();
  const s = formatExpiry(tomorrow, now, 'en-US');
  expect(s).toMatch(/^until tomorrow, 12:52/);
  expect(s).not.toMatch(/:31/);
  expect(formatExpiry(new Date(2026, 10, 30, 9, 5).toISOString(), now, 'en-US')).toMatch(/^until Monday, 9:05/);
  expect(expiryLine(tomorrow, now, 'en-US')).toMatch(/^Works for 24 hours · until tomorrow/);
});

test('vault tags', () => {
  expect(vaultTags({ mode: 'apart', budget: 1, energy: 'med' })).toEqual(['Apart · at home', 'Under $30', 'About 2 hours']);
  expect(vaultTags({ mode: 'together', budget: 0, energy: 'low' })).toEqual(['Together · out', 'Free', 'Easy']);
  expect(vaultTags({ mode: 'together', budget: 2, energy: 'high' })).toEqual(['Together · out', 'Treat', 'A full day']);
});

test('offline copy', () => {
  const now = new Date('2026-11-27T14:14:00Z');
  expect(offlineBody('Mika', new Date('2026-11-27T14:05:00Z'), now)).toMatch(/^Mika’s sky was updated 9 min ago\. Hearts you send wait here/);
  expect(offlineBody('Mika', new Date('2026-11-27T14:14:00Z'), now)).toMatch(/^Mika’s sky was updated just now\./);
  expect(offlineBody('Mika', null)).toContain('may be out of date');
  expect(waitingLine(1)).toBe('1 heart waiting to send');
  expect(waitingLine(3)).toBe('3 hearts waiting to send');
});

describe('delete account re-auth flow (A-07)', () => {
  const mk = (o: Partial<DeleteDeps> = {}): DeleteDeps & { calls: string[] } => {
    const calls: string[] = [];
    return Object.assign({
      sendCode: async () => { calls.push('send'); return { error: null }; },
      verifyCode: async () => { calls.push('verify'); return { error: null }; },
      deleteAccount: async () => { calls.push('delete'); return { error: null }; },
      isReauthRequired: async () => false,
    }, o, { calls });
  };
  test('happy path: verify then delete', async () => {
    const d = mk();
    expect(await confirmDelete('a@b.c', '123456', d)).toEqual({ kind: 'deleted' });
    expect(d.calls).toEqual(['verify', 'delete']);
  });
  test('wrong code never calls delete', async () => {
    const d = mk({ verifyCode: async () => ({ error: { message: 'Token has expired or is invalid' } }) });
    expect(await confirmDelete('a@b.c', '000000', d)).toEqual({ kind: 'wrong_code' });
    expect(d.calls).toEqual([]);
  });
  test('reauth_required resends a code', async () => {
    const d = mk({ deleteAccount: async () => ({ error: new Error('403') }), isReauthRequired: async () => true });
    expect(await confirmDelete('a@b.c', '123456', d)).toEqual({ kind: 'reauth', resent: true });
    expect(d.calls).toEqual(['verify', 'send']);
  });
  test('other delete errors surface', async () => {
    const e = new Error('boom');
    const r = await confirmDelete('a@b.c', '123456', mk({ deleteAccount: async () => ({ error: e }) }));
    expect(r).toEqual({ kind: 'error', error: e });
  });
  test('send: rate limit still lets them enter the code; other errors fail', async () => {
    expect(await sendDeleteCode('a@b.c', mk())).toEqual({ ok: true });
    expect(await sendDeleteCode('a@b.c', mk({ sendCode: async () => ({ error: { status: 429, message: 'rate limit' } }) }))).toEqual({ ok: true });
    expect((await sendDeleteCode('a@b.c', mk({ sendCode: async () => ({ error: { message: 'smtp down' } }) }))).ok).toBe(false);
  });
  test('functionErrorCode reads the body, copy is plain', async () => {
    expect(await functionErrorCode({ context: { json: async () => ({ error: 'reauth_required' }) } })).toBe('reauth_required');
    expect(await functionErrorCode(new Error('x'))).toBeNull();
    expect(COPY.sent('a@b.c')).toBe('To keep your account safe, we sent a code to a@b.c. Enter it to delete your account.');
  });
});

describe('readyRows (R7-03 waiting screen)', () => {
  const { readyRows } = require('../src/lib/inviteFormat');
  const parse = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  it('lists name, sleep times and place from the saved profile', () => {
    expect(readyRows({ display_name: ' Mika ', timezone: 'Asia/Singapore', sleep_start: '23:00:00', sleep_end: '07:00:00' }, false, () => 'Singapore', parse)).toEqual([
      { label: 'Your name', value: 'Mika' },
      { label: 'Your sleep times', value: '11:00 pm to 7:00 am' },
      { label: 'Your time zone', value: 'Singapore' },
    ]);
  });
  it('skips what is missing and falls back to the raw zone', () => {
    expect(readyRows({ display_name: '', timezone: 'Etc/GMT-3', sleep_start: null, sleep_end: '07:00' }, true, () => '', parse)).toEqual([{ label: 'Your time zone', value: 'Etc/GMT-3' }]);
    expect(readyRows(undefined, true, () => '', parse)).toEqual([]);
  });
});

describe('showCoupleError (C-01, R15-51)', () => {
  const g = { signedIn: true, hasData: false, isError: false, hadError: false };
  it('shows when the couple lookup failed with nothing cached', () => { expect(showCoupleError({ ...g, isError: true })).toBe(true); });
  it('stays up while a retry is in flight (query back to pending, isError false)', () => { expect(showCoupleError({ ...g, hadError: true })).toBe(true); });
  it('goes away once couple data arrives', () => { expect(showCoupleError({ ...g, hasData: true, isError: true, hadError: true })).toBe(false); });
  it('never shows on a plain first load or when signed out', () => {
    expect(showCoupleError(g)).toBe(false);
    expect(showCoupleError({ ...g, signedIn: false, isError: true, hadError: true })).toBe(false);
  });
});

describe('linkAfterGate (a link opened while offline)', () => {
  const wanted = { pathname: '/visit/plan', segments: ['visit', 'plan'], params: { fresh: '1' } };
  const ok = { signedIn: true, coupleActive: true, needsProfile: false, welcomePending: false };
  it('brings back the linked page with its params', () => {
    expect(linkAfterGate(wanted, ok)).toEqual({ pathname: '/visit/plan', params: { fresh: '1' } });
  });
  it('does nothing without a remembered page, or for Today', () => {
    expect(linkAfterGate(null, ok)).toBeNull();
    expect(linkAfterGate({ pathname: '/', segments: ['(tabs)'], params: {} }, ok)).toBeNull();
  });
  it('never brings back onboarding, invite links, partner-left or welcome-back', () => {
    for (const first of ['(onboarding)', 'i', 'partner-left', 'welcome-back']) {
      expect(linkAfterGate({ pathname: '/x', segments: [first], params: {} }, ok)).toBeNull();
    }
  });
  it('drops it when signed out, not paired, in setup or owed the welcome back screen', () => {
    for (const change of [{ signedIn: false }, { coupleActive: false }, { needsProfile: true }, { welcomePending: true }]) {
      expect(linkAfterGate(wanted, { ...ok, ...change })).toBeNull();
    }
  });
});
