// Pure password rules and Supabase error mapping (no native imports, unit-tested). Passwords are never trimmed or logged.
import type { TKey } from '../i18n/types';

export const MIN_PASSWORD = 12;
export const MAX_PASSWORD_BYTES = 72; // server limit, counted in UTF-8 bytes

export function utf8Length(s: string): number {
  let n = 0;
  for (const ch of s) { const c = ch.codePointAt(0)!; n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
  return n;
}

export type PasswordProblem = 'short' | 'long';
/** Checks a new password. Never used at log-in. */
export const passwordProblem = (pw: string): PasswordProblem | null =>
  utf8Length(pw) > MAX_PASSWORD_BYTES ? 'long' : [...pw].length < MIN_PASSWORD ? 'short' : null;

export type PasswordErrorKind = 'exists' | 'weak' | 'short' | 'long' | 'wrong_login' | 'not_confirmed' | 'same' | 'current_wrong' | 'rate' | 'other';
type AuthErr = { code?: string; status?: number; message?: string } | null | undefined;

/** `typed` is the password that was sent: "easy to guess" only makes sense when it is long enough. */
export function passwordErrorKind(err: AuthErr, typed?: string): PasswordErrorKind {
  if (!err) return 'other';
  const m = (err.message ?? '').toLowerCase();
  if (err.code === 'user_already_exists' || err.code === 'email_exists') return 'exists';
  if (err.code === 'weak_password') return typed !== undefined && passwordProblem(typed) === 'short' ? 'short' : 'weak';
  if (m.includes('longer than 72')) return 'long';
  if (err.code === 'invalid_credentials') return 'wrong_login';
  if (err.code === 'email_not_confirmed') return 'not_confirmed';
  if (err.code === 'same_password') return 'same';
  if (err.code === 'current_password_invalid' || err.code === 'current_password_required') return 'current_wrong';
  if (err.status === 429 || err.code === 'over_request_rate_limit' || err.code === 'over_email_send_rate_limit' || m.includes('rate limit') || m.includes('security purposes')) return 'rate';
  return 'other';
}

/** Copy for a kind, or null when the screen should fall back to friendlyError. */
export const PASSWORD_MESSAGE: Record<PasswordErrorKind, TKey | null> = {
  exists: null,
  weak: 'auth.password.easyToGuess',
  short: 'auth.password.tooShort',
  long: 'auth.password.tooLong',
  wrong_login: 'auth.password.wrongLogin',
  not_confirmed: null,
  same: 'auth.password.same',
  current_wrong: 'auth.password.wrongCurrent',
  rate: 'auth.password.rate',
  other: null,
};

// The password page tells Ways to sign in, once, that a password was just added.
let added = false;
export const markPasswordAdded = () => { added = true; };
export const takePasswordAdded = () => { const was = added; added = false; return was; };
