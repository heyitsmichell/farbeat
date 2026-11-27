// Email-code sending shared by the email and code screens. Cooldown lives at module level so it survives navigation.
import { supabase } from './supabase';
import { friendlyError } from './errors';

export const COOLDOWN_MS = 60_000;
export const RATE_LIMIT_MSG = 'Please wait a moment before requesting another code.';

export function isRateLimit(e: { status?: number; message?: string }) {
  const m = (e.message ?? '').toLowerCase();
  return e.status === 429 || m.includes('security purposes') || m.includes('rate limit');
}

let deadline = 0;
let lastEmail = '';
export const lastCodeEmail = () => lastEmail;
export const startCooldown = () => { deadline = Date.now() + COOLDOWN_MS; };
export const secondsLeft = (now = Date.now()) => Math.max(0, Math.ceil((deadline - now) / 1000));
export const isValidEmail = (e: string) => /^\S+@\S+\.\S+$/.test(e.trim());

/** Sends the code. `proceed` = go to the code screen (also on rate limit: a code was probably sent a moment ago). */
export async function sendOtp(email: string): Promise<{ proceed: boolean; error: string | null }> {
  const clean = email.trim();
  const { error } = await supabase.auth.signInWithOtp({ email: clean });
  if (error) {
    if (isRateLimit(error)) { lastEmail = clean; startCooldown(); return { proceed: true, error: RATE_LIMIT_MSG }; }
    return { proceed: false, error: friendlyError(error) };
  }
  lastEmail = clean;
  startCooldown();
  return { proceed: true, error: null };
}
