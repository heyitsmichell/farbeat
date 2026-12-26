const mockSignIn = jest.fn();
const mockSignOut = jest.fn();
const mockGetSession = jest.fn();
jest.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: {
      signUp: (...a: unknown[]) => mockSignIn(...a),
      resetPasswordForEmail: (...a: unknown[]) => mockSignIn(...a),
      signOut: (...a: unknown[]) => mockSignOut(...a),
      getSession: (...a: unknown[]) => mockGetSession(...a),
    },
  },
}));
jest.mock('../src/lib/delightApi', () => ({ revokeWidgetTokens: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/widgets/credentials', () => ({ storedDeviceId: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/pushRegistration', () => ({ unregisterPush: jest.fn().mockResolvedValue(undefined) }));

import { captchaNavAllowed, CAPTCHA_ORIGIN, parseCaptchaMessage, isCaptchaError, captchaOptions, turnstileHtml, turnstileSiteKey, captchaTimeoutMs, CAPTCHA_INTERACTIVE_TIMEOUT_MS, CAPTCHA_TIMEOUT_MS } from '../src/lib/captcha';
import { signUpWithPassword, sendCode, normalizeOtpInput, hasLiveCode, forgetSentCode, CODE_REUSE_MS } from '../src/lib/otpFlow';
import { friendlyError } from '../src/lib/errors';
import { signOutEverywhere } from '../src/lib/signOut';

describe('parseCaptchaMessage', () => {
  it('reads a token', () => expect(parseCaptchaMessage('{"type":"token","token":"abc"}')).toEqual({ type: 'token', token: 'abc' }));
  it('reads error, expired and show', () => {
    expect(parseCaptchaMessage('{"type":"error"}')).toEqual({ type: 'error' });
    expect(parseCaptchaMessage('{"type":"expired"}')).toEqual({ type: 'expired' });
    expect(parseCaptchaMessage('{"type":"show"}')).toEqual({ type: 'show' });
  });
  it('ignores junk', () => {
    expect(parseCaptchaMessage('nope')).toBeNull();
    expect(parseCaptchaMessage('{"type":"token"}')).toBeNull();
    expect(parseCaptchaMessage(5)).toBeNull();
  });
});

describe('captchaNavAllowed', () => {
  it('allows blank pages, our origin and Cloudflare https', () => {
    expect(captchaNavAllowed('about:blank')).toBe(true);
    expect(captchaNavAllowed(CAPTCHA_ORIGIN)).toBe(true);
    expect(captchaNavAllowed(CAPTCHA_ORIGIN + '/x')).toBe(true);
    expect(captchaNavAllowed('https://challenges.cloudflare.com/x')).toBe(true);
  });
  it('blocks everything else', () => {
    expect(captchaNavAllowed('http://challenges.cloudflare.com')).toBe(false);
    expect(captchaNavAllowed('https://evil.example')).toBe(false);
    expect(captchaNavAllowed('javascript:alert(1)')).toBe(false);
    expect(captchaNavAllowed('garbage')).toBe(false);
  });
});

describe('captcha helpers', () => {
  it('detects captcha errors', () => {
    expect(isCaptchaError({ message: 'captcha verification process failed' })).toBe(true);
    expect(isCaptchaError({ message: 'other' })).toBe(false);
  });
  it('omits the field without a token', () => {
    expect(captchaOptions(undefined)).toEqual({});
    expect(captchaOptions('t')).toEqual({ captchaToken: 't' });
  });
  it('has no site key by default', () => expect(turnstileSiteKey()).toBeUndefined());
  it('builds html with the key and theme', () => {
    const h = turnstileHtml('KEY', true);
    expect(h).toContain('"KEY"');
    expect(h).toContain("'dark'");
    expect(h).toContain('interaction-only');
  });
  it('maps captcha errors to friendly copy', () => {
    expect(friendlyError({ message: 'captcha protection: request disallowed' })).toBe("We couldn’t check that you’re a person. Please try again.");
  });
});

describe('code sending captcha', () => {
  beforeEach(() => mockSignIn.mockReset().mockResolvedValue({ data: {}, error: null }));
  it('passes the token', async () => {
    await signUpWithPassword('a@b.co', 'twelve letters', 'tok');
    expect(mockSignIn).toHaveBeenCalledWith({ email: 'a@b.co', password: 'twelve letters', options: { captchaToken: 'tok' } });
  });
  it('sends no token when there is none', async () => {
    await sendCode('recovery', 'a@b.co');
    expect(mockSignIn).toHaveBeenCalledWith('a@b.co', {});
  });
});

describe('live code reuse (R15-52)', () => {
  beforeEach(() => { forgetSentCode(); mockSignIn.mockReset().mockResolvedValue({ data: {}, error: null }); });
  it('reuses a code sent to the same address within its lifetime', async () => {
    const t0 = Date.now();
    await sendCode('recovery', 'a@b.co');
    expect(hasLiveCode('a@b.co', 'recovery', t0 + 5 * 60_000)).toBe(true);
    expect(hasLiveCode(' a@b.co ', 'recovery', t0 + 5 * 60_000)).toBe(true);
  });
  it('not for another address or purpose, after the lifetime, or once the code is spent', async () => {
    const t0 = Date.now();
    await sendCode('recovery', 'a@b.co');
    expect(hasLiveCode('x@b.co', 'recovery', t0)).toBe(false);
    expect(hasLiveCode('a@b.co', 'signup', t0)).toBe(false);
    expect(hasLiveCode('a@b.co', 'recovery', t0 + CODE_REUSE_MS + 1_000)).toBe(false);
    forgetSentCode();
    expect(hasLiveCode('a@b.co', 'recovery', t0)).toBe(false);
  });
  it('a failed send leaves nothing to reuse', async () => {
    mockSignIn.mockResolvedValue({ data: {}, error: { status: 500, message: 'boom' } });
    await sendCode('recovery', 'a@b.co');
    expect(hasLiveCode('a@b.co', 'recovery')).toBe(false);
  });
});

describe('captcha timeout choice (QA-O61)', () => {
  test('30 s silent, 3 min interactive', () => {
    expect(captchaTimeoutMs(false)).toBe(CAPTCHA_TIMEOUT_MS);
    expect(captchaTimeoutMs(true)).toBe(CAPTCHA_INTERACTIVE_TIMEOUT_MS);
    expect(CAPTCHA_INTERACTIVE_TIMEOUT_MS).toBe(180_000);
  });
});

describe('normalizeOtpInput', () => {
  it.each([['123 456', '123456'], ['12-34-56', '123456'], ['Your code is 482193.', '482193'], ['12', '12'], ['1234567', '123456']])('%s', (i, o) => {
    expect(normalizeOtpInput(i)).toBe(o);
  });
});

describe('signOutEverywhere', () => {
  beforeEach(() => jest.clearAllMocks());

  it('signs out with local scope', async () => {
    mockSignOut.mockResolvedValue({ error: null });
    await signOutEverywhere();
    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('treats an error as success when no session remains', async () => {
    mockSignOut.mockResolvedValue({ error: new Error('Network request failed') });
    mockGetSession.mockResolvedValue({ data: { session: null } });
    await expect(signOutEverywhere()).resolves.toEqual({ error: null });
  });

  it('returns the error when a session remains', async () => {
    const err = new Error('boom');
    mockSignOut.mockResolvedValue({ error: err });
    mockGetSession.mockResolvedValue({ data: { session: { access_token: 'x' } } });
    await expect(signOutEverywhere()).resolves.toEqual({ error: err });
  });
});
