import {
  canChangeEmail, checkNewEmail, emailErrorCopy, emailErrorKind, exportErrorCopy, exportReducer, EXPORT_COPY, maskEmail, parseExportResponse, resendLabel, type ExportState,
} from '../src/lib/accountApi';

describe('change email', () => {
  test('validation', () => {
    expect(checkNewEmail('nope').ok).toBe(false);
    expect(checkNewEmail('a@b.co', 'A@B.co')).toEqual({ ok: false, message: 'That is already your email.' });
    expect(checkNewEmail(' new@b.co ', 'old@b.co')).toEqual({ ok: true, email: 'new@b.co' });
  });
  test('mask', () => {
    expect(maskEmail('sam.lee@mail.com')).toBe('s••••••@mail.com');
    expect(maskEmail('')).toBe('');
  });
  test('provider gating', () => {
    expect(canChangeEmail(null)).toBe(false);
    expect(canChangeEmail({ user: { app_metadata: { provider: 'email' }, identities: [{ provider: 'email' }] } })).toBe(true);
    expect(canChangeEmail({ user: { app_metadata: { provider: 'apple' }, identities: [{ provider: 'apple' }] } })).toBe(false);
    expect(canChangeEmail({ user: { app_metadata: { provider: 'google' } } })).toBe(false);
    expect(canChangeEmail({ user: { identities: [{ provider: 'google' }] } })).toBe(false);
    expect(canChangeEmail({ user: { app_metadata: { provider: 'email' }, identities: [{ provider: 'email' }, { provider: 'apple' }] } })).toBe(true);
  });
  test('error mapping', () => {
    expect(emailErrorKind({ status: 429 })).toBe('rate');
    expect(emailErrorKind({ code: 'email_exists' })).toBe('in_use');
    expect(emailErrorKind({ message: 'Email address already been registered' })).toBe('in_use');
    expect(emailErrorKind({ message: 'Token has expired or is invalid' })).toBe('invalid_code');
    expect(emailErrorKind({ code: 'otp_expired', message: 'Token has expired' })).toBe('expired');
    expect(emailErrorKind({ message: 'captcha failed' })).toBe('captcha');
    expect(emailErrorKind(null)).toBe('other');
    expect(emailErrorCopy({ code: 'email_exists' })).toMatch(/already used/);
  });
  test('resend label', () => {
    expect(resendLabel(42)).toBe('Resend code in 0:42');
    expect(resendLabel(60)).toBe('Resend code in 1:00');
  });
});

describe('data export state machine', () => {
  const idle: ExportState = { kind: 'idle' };
  test('happy path', () => {
    const r = exportReducer(idle, { type: 'request' });
    expect(r.kind).toBe('requesting');
    expect(exportReducer(r, { type: 'done', url: 'https://x', expiresAt: '2026-12-07T00:00:00Z' })).toEqual({ kind: 'ready', url: 'https://x', expiresAt: '2026-12-07T00:00:00Z' });
  });
  test('failure, retry and cancel', () => {
    const req = exportReducer(idle, { type: 'request' });
    const f = exportReducer(req, { type: 'fail', message: 'm' });
    expect(f).toEqual({ kind: 'failed', message: 'm' });
    expect(exportReducer(f, { type: 'cancel' }).kind).toBe('cancelled');
    expect(exportReducer(f, { type: 'request' }).kind).toBe('requesting');
    expect(exportReducer(req, { type: 'cancel' }).kind).toBe('cancelled');
  });
  test('ignores events out of order', () => {
    expect(exportReducer(idle, { type: 'done', url: 'https://x', expiresAt: 'e' })).toBe(idle);
    expect(exportReducer(idle, { type: 'cancel' })).toBe(idle);
    const ready: ExportState = { kind: 'ready', url: 'https://x', expiresAt: 'e' };
    expect(exportReducer(ready, { type: 'request' })).toBe(ready);
  });
  test('response parsing and copy', () => {
    expect(parseExportResponse({ url: 'https://s/x', expires_at: 'e' })).toEqual({ url: 'https://s/x', expiresAt: 'e' });
    expect(parseExportResponse({ url: 'http://s/x', expires_at: 'e' })).toBeNull();
    expect(parseExportResponse(null)).toBeNull();
    expect(exportErrorCopy({ error: 'EXPORT_RATE_LIMITED' })).toBe(EXPORT_COPY.rateLimited);
    expect(exportErrorCopy(null)).toBe(EXPORT_COPY.failed);
  });
});

describe('export reducer: existing file', () => {
  it('shows an existing ready file from idle or after a rate-limit failure', () => {
    const { exportReducer } = require('../src/lib/accountApi');
    expect(exportReducer({ kind: 'idle' }, { type: 'existing', url: 'https://x', expiresAt: '2026-12-07T00:00:00Z' }).kind).toBe('ready');
    expect(exportReducer({ kind: 'failed', message: 'm' }, { type: 'existing', url: 'https://x', expiresAt: '2026-12-07T00:00:00Z' }).kind).toBe('ready');
    expect(exportReducer({ kind: 'requesting' }, { type: 'existing', url: 'https://x', expiresAt: 'z' }).kind).toBe('requesting');
  });
});
