const mockSignIn = jest.fn();
jest.mock('../src/lib/supabase', () => ({ supabase: { auth: { signInWithOtp: (...a: unknown[]) => mockSignIn(...a) } } }));
import { captchaNavAllowed, CAPTCHA_ORIGIN, parseCaptchaMessage, isCaptchaError, captchaOptions, turnstileHtml, turnstileSiteKey } from '../src/lib/captcha';
import { sendOtp } from '../src/lib/otpFlow';
import { friendlyError } from '../src/lib/errors';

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
    expect(friendlyError({ message: 'captcha protection: request disallowed' })).toBe("We couldn't check that you're a person. Please try again.");
  });
});

describe('sendOtp captcha', () => {
  beforeEach(() => mockSignIn.mockReset().mockResolvedValue({ error: null }));
  it('passes the token', async () => {
    await sendOtp('a@b.co', 'tok');
    expect(mockSignIn).toHaveBeenCalledWith({ email: 'a@b.co', options: { captchaToken: 'tok' } });
  });
  it('sends no token when none', async () => {
    await sendOtp('a@b.co');
    expect(mockSignIn).toHaveBeenCalledWith({ email: 'a@b.co', options: {} });
  });
});

import { captchaTimeoutMs, CAPTCHA_INTERACTIVE_TIMEOUT_MS, CAPTCHA_TIMEOUT_MS } from '../src/lib/captcha';
describe('captcha timeout choice (QA-O61)', () => {
  test('30 s silent, 3 min interactive', () => {
    expect(captchaTimeoutMs(false)).toBe(CAPTCHA_TIMEOUT_MS);
    expect(captchaTimeoutMs(true)).toBe(CAPTCHA_INTERACTIVE_TIMEOUT_MS);
    expect(CAPTCHA_INTERACTIVE_TIMEOUT_MS).toBe(180_000);
  });
});
