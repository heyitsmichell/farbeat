// Email-code sending shared by the email and code screens. Cooldown lives at module level so it survives navigation.
import { supabase } from './supabase';
import { friendlyError } from './errors';
import { captchaOptions } from './captcha';

export const COOLDOWN_MS = 60_000;
export const RATE_LIMIT_MSG = 'Please wait a moment before requesting another code.';

export function isRateLimit(e: { status?: number; message?: string }) {
  const m = (e.message ?? '').toLowerCase();
  return e.status === 429 || m.includes('security purposes') || m.includes('rate limit');
}

/** Hosted Auth email code lifetime (HANDOFF: 600 s). Kept a minute short so we never send someone to a dead code. */
export const CODE_REUSE_MS = 9 * 60_000;

let deadline = 0;
let lastEmail = '';
let sentAt = 0;
export const lastCodeEmail = () => lastEmail;
export const startCooldown = (now = Date.now()) => { deadline = now + COOLDOWN_MS; sentAt = now; };
export const secondsLeft = (now = Date.now()) => Math.max(0, Math.ceil((deadline - now) / 1000));
/** R15-52: a code sent to this address is still usable, so the email screen can go straight to the code screen. */
export const hasLiveCode = (email: string, now = Date.now()) => !!lastEmail && lastEmail === email.trim() && now - sentAt < CODE_REUSE_MS;
/** After a successful verify the code is spent: the next sign-in must send a new one. */
export const forgetSentCode = () => { lastEmail = ''; sentAt = 0; deadline = 0; };
export { isFullEmail as isValidEmail } from "./authCopy";

/** Sends the code. `proceed` = go to the code screen (also on rate limit: a code was probably sent a moment ago). */
export async function sendOtp(email: string, captchaToken?: string | null): Promise<{ proceed: boolean; error: string | null }> {
  const clean = email.trim();
  const { error } = await supabase.auth.signInWithOtp({ email: clean, options: captchaOptions(captchaToken) });
  if (error) {
    if (isRateLimit(error)) { lastEmail = clean; startCooldown(); return { proceed: true, error: RATE_LIMIT_MSG }; }
    return { proceed: false, error: friendlyError(error) };
  }
  lastEmail = clean;
  startCooldown();
  return { proceed: true, error: null };
}

// "Use a different email": the code screen leaves the old address here; the email screen clears its field and offers it back.
let differentFrom: string | null = null;
export const markDifferentEmail = (email: string) => { differentFrom = email; };
export const takeDifferentEmail = () => { const e = differentFrom; differentFrom = null; return e; };

/** Keeps only digits, first 6. Handles paste and SMS autofill ('Your code is 482193.'). */
export const normalizeOtpInput = (raw: string): string => raw.replace(/\D/g, '').slice(0, 6);
