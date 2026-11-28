import { isFullEmail, otpErrorKind, otpErrorCopy, OTP_INVALID_MSG, OTP_EXPIRED_MSG } from '../src/lib/authCopy';
import { formatExpiry, expiryLine } from '../src/lib/inviteFormat';
import { vaultTags } from '../src/lib/vaultTags';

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

import { offlineBody, waitingLine } from '../src/lib/offline';
test('offline copy', () => {
  const now = new Date('2026-11-27T14:14:00Z');
  expect(offlineBody('Mika', new Date('2026-11-27T14:05:00Z'), now)).toMatch(/^Mika's sky was updated 9 min ago\. Hearts you send wait here/);
  expect(offlineBody('Mika', new Date('2026-11-27T14:14:00Z'), now)).toMatch(/^Mika's sky was updated just now\./);
  expect(offlineBody('Mika', null)).toContain('may be out of date');
  expect(waitingLine(1)).toBe('1 heart waiting to send');
  expect(waitingLine(3)).toBe('3 hearts waiting to send');
});
