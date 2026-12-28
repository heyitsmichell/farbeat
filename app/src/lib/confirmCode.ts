// "Confirm it's you": the decisions, as pure functions (unit-tested), and the two calls that send and check the code.
import { emailErrorKind } from './accountApi';
import { captchaOptions } from './captcha';

export const RECENT_SEC = 300;
/** The claims inside a JWT, unchecked. Throws when unreadable. */
export function jwtClaims(token: string): unknown {
  const part = token.split('.')[1]!;
  return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')));
}
/** True after a password or email code sign-in in the last 5 minutes. Google and Apple don't count; unreadable = no. */
export function isRecentProof(accessToken: string | null | undefined, nowMs: number): boolean {
  try {
    const { amr } = jwtClaims(accessToken!) as { amr?: { method?: unknown; timestamp?: unknown }[] };
    const cutoff = Math.floor(nowMs / 1000) - RECENT_SEC;
    return !!amr?.some((a) => (a.method === 'otp' || a.method === 'password') && typeof a.timestamp === 'number' && a.timestamp >= cutoff);
  } catch { return false; }
}

type Err = { code?: string; status?: number; message?: string; name?: string } | null | undefined;
export type FailKind = 'offline' | 'rate' | 'wrong' | 'other';
export function failKind(err: unknown): FailKind {
  const e = err as Err;
  const m = (e?.message ?? '').toLowerCase();
  if (e?.status === 0 || /network request failed|failed to fetch/.test(m) || (e?.name === 'AuthRetryableFetchError' && !e.status)) return 'offline';
  const kind = emailErrorKind(e);
  return kind === 'rate' ? 'rate' : kind === 'invalid_code' || kind === 'expired' ? 'wrong' : 'other';
}

export const sameEmail = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** After an accepted code. Only the server's own answer carrying the new address counts as changed. */
export function emailStep(step: 'current' | 'new', answerEmail: string | null | undefined, wanted: string): 'done' | 'next' | 'fail' {
  if (sameEmail(answerEmail, wanted)) return 'done';
  return step === 'current' ? 'next' : 'fail';
}

/** After asking for the pair of codes. A rate limit moves on only if codes for this address already went out. */
export function afterEmailSend(error: unknown, wanted: string, sentFor: string | null, currentConfirmed: boolean): 'current' | 'new' | 'stay' {
  if (!error) return 'current';
  if (failKind(error) !== 'rate' || !sameEmail(sentFor, wanted)) return 'stay';
  return currentConfirmed ? 'new' : 'current';
}

/** The line to show for a failure, or null for the general message. */
export function failKey(kind: FailKind, hasCode: boolean) {
  if (kind === 'offline') return hasCode ? 'settings.confirm.offlineKeep' as const : 'settings.confirm.offline' as const;
  if (kind === 'rate') return 'auth.password.rate' as const;
  if (kind === 'wrong') return 'settings.confirm.wrong' as const;
  return null;
}

// A code sent a little while ago still works (10 minutes, kept a minute short).
let last = { email: '', at: 0 };
export const markCodeSent = (email: string, now = Date.now()) => { last = { email, at: now }; };
export const forgetCodeSent = () => { last = { email: '', at: 0 }; };
export const codeSentRecently = (email: string, now = Date.now()) => sameEmail(last.email, email) && now - last.at < 9 * 60_000;

// The same proof delete-account uses. It never creates a user.
export async function sendConfirmCode(email: string, captchaToken?: string): Promise<{ error: unknown }> {
  const { supabase } = require('./supabase') as typeof import('./supabase');
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false, ...captchaOptions(captchaToken) } });
  return { error };
}
export async function checkConfirmCode(email: string, token: string): Promise<{ error: unknown }> {
  const { supabase } = require('./supabase') as typeof import('./supabase');
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
  return { error };
}
