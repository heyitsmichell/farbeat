// A-07: deleting an account needs a fresh email code (the delete-account function answers 403 {"error":"reauth_required"} otherwise).
// Pure orchestration with injected I/O so the branches are unit-tested; the screen supplies the Supabase calls.
// (Kept free of supabase imports so it is unit-testable; isRateLimit mirrors otpFlow.isRateLimit.)
const RATE_LIMIT_MSG = 'Please wait a moment before requesting another code.';
function isRateLimit(e: { status?: number; message?: string }) {
  const m = (e.message ?? '').toLowerCase();
  return e.status === 429 || m.includes('security purposes') || m.includes('rate limit');
}

export const REAUTH_ERROR = 'reauth_required';
export const COPY = {
  sent: (email: string) => `To keep your account safe, we sent a code to ${email}. Enter it to delete your account.`,
  expired: 'That code has expired. We sent a new one.',
  wrong: "That code didn't work. Check it and try again.",
  noEmail: "We couldn't verify it's you. Sign out, sign back in with your email, and try again.",
} as const;

type Err = { message?: string; status?: number } | null | undefined;
export type DeleteDeps = {
  sendCode(email: string): Promise<{ error: Err }>;
  /** Returns the fresh session's access token: the function checks the otp timestamp inside that exact token. */
  verifyCode(email: string, token: string): Promise<{ error: Err; accessToken?: string | null }>;
  deleteAccount(accessToken?: string | null): Promise<{ error: unknown | null }>;
  /** True when the function error body says reauth_required. */
  isReauthRequired(error: unknown): Promise<boolean>;
};

export type SendResult = { ok: true } | { ok: false; message: string | null; error?: unknown };
export async function sendDeleteCode(email: string, d: DeleteDeps): Promise<SendResult> {
  const { error } = await d.sendCode(email);
  if (!error) return { ok: true };
  if (isRateLimit(error)) return { ok: true }; // a code went out a moment ago; let them enter it
  return { ok: false, message: null, error };
}

export type ConfirmResult =
  | { kind: 'deleted' }
  | { kind: 'wrong_code' }
  | { kind: 'reauth'; resent: boolean } // the server still wants a fresh code; a new one was sent
  | { kind: 'error'; error: unknown };
export async function confirmDelete(email: string, code: string, d: DeleteDeps): Promise<ConfirmResult> {
  const v = await d.verifyCode(email, code);
  if (v.error) return isRateLimit(v.error) ? { kind: 'error', error: new Error(RATE_LIMIT_MSG) } : { kind: 'wrong_code' };
  const { error } = await d.deleteAccount(v.accessToken);
  if (!error) return { kind: 'deleted' };
  if (await d.isReauthRequired(error)) {
    const s = await d.sendCode(email);
    return { kind: 'reauth', resent: !s.error || isRateLimit(s.error) };
  }
  return { kind: 'error', error };
}

/** Reads {"error": "..."} from a FunctionsHttpError (its `context` is the fetch Response). */
export async function functionErrorCode(error: unknown): Promise<string | null> {
  try {
    const ctx = (error as { context?: { json?: () => Promise<unknown>; clone?: () => { json: () => Promise<unknown> } } })?.context;
    const body = (await (ctx?.clone ? ctx.clone().json() : ctx?.json?.())) as { error?: unknown } | undefined;
    return typeof body?.error === 'string' ? body.error : null;
  } catch { return null; }
}
export const isReauthError = async (e: unknown) => (await functionErrorCode(e)) === REAUTH_ERROR;
