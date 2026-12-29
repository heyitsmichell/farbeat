// Email codes and password calls shared by the sign-in screens. Cooldown lives at module level so it survives navigation.
import { onlineManager } from '@tanstack/react-query';
import { supabase } from './supabase';
import { friendlyError } from './errors';
import { captchaOptions } from './captcha';
import { passwordErrorKind, type PasswordErrorKind } from './passwordLogic';
import { clearPendingPassword, holdGate, pendingPasswordFor, releaseGate } from './recoveryHold';

export const COOLDOWN_MS = 60_000;
export const RATE_LIMIT_MSG = 'Please wait a moment before requesting another code.';

export function isRateLimit(e: { status?: number; message?: string }) {
  const m = (e.message ?? '').toLowerCase();
  return e.status === 429 || m.includes('security purposes') || m.includes('rate limit');
}

/** Hosted Auth email code lifetime (HANDOFF: 600 s). Kept a minute short so we never send someone to a dead code. */
export const CODE_REUSE_MS = 9 * 60_000;

export type CodePurpose = 'signup' | 'recovery';
export const codePurpose = (v: unknown): CodePurpose => (v === 'recovery' ? 'recovery' : 'signup');

let deadline = 0;
let lastEmail = '';
let lastPurpose: CodePurpose = 'signup';
let sentAt = 0;
export const lastCodeEmail = () => lastEmail;
export const startCooldown = (now = Date.now()) => { deadline = now + COOLDOWN_MS; sentAt = now; };
export const secondsLeft = (now = Date.now()) => Math.max(0, Math.ceil((deadline - now) / 1000));
/** R15-52: a code sent to this address for the same purpose is still usable, so go straight to the code screen. */
export const hasLiveCode = (email: string, purpose: CodePurpose, now = Date.now()) =>
  !!lastEmail && lastEmail === email.trim() && lastPurpose === purpose && now - sentAt < CODE_REUSE_MS;
/** After a successful verify the code is spent: the next one must be sent anew. */
export const forgetSentCode = () => { lastEmail = ''; sentAt = 0; deadline = 0; };
export { isFullEmail as isValidEmail } from "./authCopy";

/** `proceed` = go to the code screen (on a rate limit only when a code for the same purpose is still usable). */
export type SendResult = { proceed: boolean; error: string | null; kind?: PasswordErrorKind; signedIn?: boolean };

type AuthErr = { code?: string; status?: number; message?: string };
function sent(email: string, purpose: CodePurpose, error: AuthErr | null, typed?: string): SendResult {
  const kind = error ? passwordErrorKind(error, typed) : null;
  // An address that already has an account looks exactly like a new one: never tell.
  if (error && kind !== 'exists') {
    if (!isRateLimit(error)) return { proceed: false, error: friendlyError(error), kind: kind! };
    // Nothing was sent: keep the time of the code that is out there, and never open the code page without one.
    return { proceed: hasLiveCode(email, purpose), error: RATE_LIMIT_MSG, kind: 'rate' };
  }
  lastEmail = email; lastPurpose = purpose;
  startCooldown();
  return { proceed: true, error: null };
}

export async function signUpWithPassword(email: string, password: string, captchaToken?: string | null): Promise<SendResult> {
  const clean = email.trim();
  const { data, error } = await supabase.auth.signUp({ email: clean, password, options: captchaOptions(captchaToken) });
  if (!error && data?.session) return { proceed: false, error: null, signedIn: true }; // server without email confirmation
  return sent(clean, 'signup', error, password);
}

/** Resend for sign-up, or (first send too) a recovery code. */
export async function sendCode(purpose: CodePurpose, email: string, captchaToken?: string | null): Promise<SendResult> {
  const clean = email.trim();
  const { error } = purpose === 'signup'
    ? await supabase.auth.resend({ type: 'signup', email: clean, options: captchaOptions(captchaToken) })
    : await supabase.auth.resetPasswordForEmail(clean, captchaOptions(captchaToken));
  return sent(clean, purpose, error);
}

export type VerifyResult = { error: AuthErr } | { error: null; next: 'app' | 'new-password' };

/**
 * Checks a code. The gate is held before the call, because the session arrives with it. After sign-up the typed
 * password is set again; if that is not certain, or after a recovery code, the hold stays for the new-password page.
 */
export async function verifyEmailCode(purpose: CodePurpose, email: string, token: string): Promise<VerifyResult> {
  const password = purpose === 'signup' ? pendingPasswordFor(email) : null;
  holdGate();
  try {
    const { error } = await supabase.auth.verifyOtp({ email, token, type: purpose });
    if (error) { releaseGate(); return { error }; }
  } catch (x) { releaseGate(); throw x; }
  forgetSentCode(); // the code is spent
  onlineManager.setOnline(true); // the server just answered: a missed “back online” must not hold up the first load (QA-P2-292)
  if (password === null) return { error: null, next: 'new-password' };
  clearPendingPassword();
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (!error || passwordErrorKind(error) === 'same') { releaseGate(); return { error: null, next: 'app' }; }
  } catch { /* not certain: ask on the new-password page */ }
  return { error: null, next: 'new-password' };
}

/** Other phones are signed out on a best-effort basis: the password is already changed. */
async function signOutOthers(): Promise<void> {
  try { await supabase.auth.signOut({ scope: 'others' }); } catch { /* must not block */ }
}

/** New-password page. `same_password` counts as success. */
export async function saveNewPassword(password: string): Promise<{ error: AuthErr | null }> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error && passwordErrorKind(error) !== 'same') return { error };
  await signOutOthers();
  clearPendingPassword();
  onlineManager.setOnline(true);
  releaseGate();
  return { error: null };
}

/**
 * Settings. `current` is left out after a recovery code. The current password is checked by logging in with it: the
 * server skips `current_password` for a session that began with an emailed code, which is every sign-up (QA-P2-296).
 * `sameIsDone` (adding a first password): "same as the old one" means it is already set.
 */
export async function changePassword(password: string, current?: { email: string; password: string; captchaToken?: string | null }, sameIsDone?: boolean): Promise<{ error: AuthErr | null }> {
  if (current) {
    const r = await supabase.auth.signInWithPassword({ email: current.email, password: current.password, options: captchaOptions(current.captchaToken) });
    if (r.error) return { error: r.error.code === 'invalid_credentials' ? { code: 'current_password_invalid', message: r.error.message, status: r.error.status } : r.error };
  }
  const { error } = await supabase.auth.updateUser(current ? { password, current_password: current.password } : { password });
  if (error && !(sameIsDone && passwordErrorKind(error) === 'same')) return { error };
  await signOutOthers();
  return { error: null };
}

// "Use a different email": the code screen leaves the old address here; the email screen clears its field and offers it back.
let differentFrom: string | null = null;
export const markDifferentEmail = (email: string) => { differentFrom = email; };
export const takeDifferentEmail = () => { const e = differentFrom; differentFrom = null; return e; };

/** Keeps only digits, first 6. Handles paste and SMS autofill ('Your code is 482193.'). */
export const normalizeOtpInput = (raw: string): string => raw.replace(/\D/g, '').slice(0, 6);
