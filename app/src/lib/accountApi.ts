// Account screens: change email and download my data. Pure helpers first (unit-tested), Supabase calls last (imported lazily).
import { isFullEmail } from './authCopy';

export const RESEND_SECONDS = 60;

// ---------- Change email ----------
export function maskEmail(email: string | null | undefined): string {
  const e = (email ?? '').trim();
  const at = e.indexOf('@');
  if (at < 1) return '';
  const local = e.slice(0, at);
  return `${local[0]}${'•'.repeat(Math.max(2, Math.min(local.length - 1, 6)))}${e.slice(at)}`;
}

type SessionLike = { user?: { email?: string | null; app_metadata?: { provider?: string } | null; identities?: { provider?: string }[] | null } } | null | undefined;

/** True only when the person signs in with an email code (no Apple or Google identity is driving the account). */
export function canChangeEmail(session: SessionLike): boolean {
  const u = session?.user;
  if (!u) return false;
  const provider = u.app_metadata?.provider;
  if (provider && provider !== 'email') return false;
  const ids = (u.identities ?? []).map((i) => i.provider).filter(Boolean);
  if (ids.length > 0 && !ids.includes('email')) return false;
  return true;
}
export const PROVIDER_NOTE = 'Signed in with Apple or Google? Change it there instead.';

export type NewEmailCheck = { ok: true; email: string } | { ok: false; message: string };
export function checkNewEmail(raw: string, current?: string | null): NewEmailCheck {
  const e = raw.trim();
  if (!isFullEmail(e)) return { ok: false, message: 'That email does not look right yet. Check it and try again.' };
  if (current && e.toLowerCase() === current.trim().toLowerCase()) return { ok: false, message: 'That is already your email.' };
  return { ok: true, email: e };
}

type AuthErr = { code?: string; status?: number; message?: string } | null | undefined;
export type EmailErrorKind = 'rate' | 'in_use' | 'invalid_code' | 'expired' | 'captcha' | 'other';
export function emailErrorKind(err: AuthErr): EmailErrorKind {
  if (!err) return 'other';
  const m = (err.message ?? '').toLowerCase();
  if (err.status === 429 || err.code === 'over_request_rate_limit' || err.code === 'over_email_send_rate_limit' || m.includes('rate limit') || m.includes('security purposes')) return 'rate';
  if (err.code === 'email_exists' || err.code === 'user_already_exists' || m.includes('already been registered') || m.includes('already registered') || m.includes('already in use')) return 'in_use';
  if (m.includes('captcha')) return 'captcha';
  if (m.includes('invalid')) return 'invalid_code';
  if (err.code === 'otp_expired' || m.includes('expired')) return 'expired';
  return 'other';
}
export const EMAIL_ERROR_COPY: Record<EmailErrorKind, string> = {
  rate: 'Please wait a moment before asking for another code.',
  in_use: 'That email is already used by another account. Try a different one.',
  invalid_code: "That code didn’t work. Check it and try again.",
  expired: 'That code has expired. Send a new one.',
  captcha: "We couldn’t check that you’re a person. Please try again.",
  other: "That didn’t go through. Give it another try in a moment.",
};
export const emailErrorCopy = (err: AuthErr): string => EMAIL_ERROR_COPY[emailErrorKind(err)];

export const resendLabel = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `Resend code in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// GoTrue does not take a captcha token on updateUser (only sign-in, sign-up and recovery), so none is sent here.
export async function requestEmailChange(email: string): Promise<{ error: AuthErr }> {
  const { supabase } = require('./supabase') as typeof import('./supabase');
  const { error } = await supabase.auth.updateUser({ email });
  return { error };
}
/** `email` is the account's address as the server answered it: nothing after the first of the two codes. */
export async function confirmEmailChange(email: string, token: string): Promise<{ error: AuthErr; email: string | null }> {
  const { supabase } = require('./supabase') as typeof import('./supabase');
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'email_change' });
  return { error, email: data?.user?.email ?? data?.session?.user?.email ?? null };
}

// ---------- Download my data ----------
export type ExportState =
  | { kind: 'idle' }
  | { kind: 'requesting' }
  | { kind: 'ready'; url: string; expiresAt: string }
  | { kind: 'failed'; message: string }
  | { kind: 'cancelled' };
export type ExportEvent =
  | { type: 'request' }
  | { type: 'done'; url: string; expiresAt: string }
  | { type: 'fail'; message: string }
  | { type: 'cancel' }
  | { type: 'existing'; url: string; expiresAt: string }
  | { type: 'reset' };

/** Request -> requesting; done only counts while requesting; cancel only while requesting or failed; a ready file stays until reset. */
export function exportReducer(s: ExportState, e: ExportEvent): ExportState {
  switch (e.type) {
    case 'request': return s.kind === 'requesting' || s.kind === 'ready' ? s : { kind: 'requesting' };
    case 'done': return s.kind === 'requesting' ? { kind: 'ready', url: e.url, expiresAt: e.expiresAt } : s;
    case 'fail': return s.kind === 'requesting' ? { kind: 'failed', message: e.message } : s;
    case 'cancel': return s.kind === 'requesting' || s.kind === 'failed' ? { kind: 'cancelled' } : s;
    case 'existing': return s.kind === 'idle' || s.kind === 'failed' ? { kind: 'ready', url: e.url, expiresAt: e.expiresAt } : s;
    case 'reset': return { kind: 'idle' };
  }
}

export const EXPORT_COPY = {
  working: 'Getting your data ready…',
  rateLimited: 'You already asked for a download today. You can ask again tomorrow.',
  failed: "We couldn’t get your data ready. Give it another try in a moment.",
} as const;

export function exportErrorCopy(body: unknown): string {
  const code = typeof body === 'object' && body ? (body as { error?: string }).error : undefined;
  return code === 'EXPORT_RATE_LIMITED' ? EXPORT_COPY.rateLimited : EXPORT_COPY.failed;
}

export function parseExportResponse(body: unknown): { url: string; expiresAt: string } | null {
  const b = body as { url?: unknown; expires_at?: unknown } | null;
  if (!b || typeof b.url !== 'string' || !/^https:\/\//.test(b.url) || typeof b.expires_at !== 'string') return null;
  return { url: b.url, expiresAt: b.expires_at };
}

export function formatExpiry(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

export async function requestDataExport(): Promise<{ url: string; expiresAt: string } | { error: string }> {
  const { supabase } = await import('./supabase');
  const { data, error } = await supabase.functions.invoke('export-data', { method: 'POST' });
  if (error) {
    let body: unknown = null;
    try { body = await (error as { context?: Response }).context?.json(); } catch { /* no body */ }
    return { error: exportErrorCopy(body) };
  }
  return parseExportResponse(data) ?? { error: EXPORT_COPY.failed };
}

export async function cancelDataExport(): Promise<void> {
  const { supabase } = await import('./supabase');
  const { data } = await supabase.from('data_exports').select('id').eq('status', 'pending').order('requested_at', { ascending: false }).limit(1).maybeSingle();
  if (data?.id) await supabase.rpc('cancel_data_export', { p_id: data.id });
}

/** The newest ready export that hasn't expired, with a fresh signed link (the user may read their own folder). R10-AND-02. */
export async function latestReadyExport(): Promise<{ url: string; expiresAt: string } | null> {
  const { supabase } = await import('./supabase');
  const { data } = await supabase.from('data_exports').select('path, expires_at')
    .eq('status', 'ready').gt('expires_at', new Date().toISOString())
    .order('ready_at', { ascending: false }).limit(1).maybeSingle();
  if (!data?.path || !data.expires_at) return null;
  const secs = Math.floor((new Date(data.expires_at).getTime() - Date.now()) / 1000);
  if (secs < 60) return null;
  const { data: signed } = await supabase.storage.from('exports').createSignedUrl(data.path, secs);
  return signed?.signedUrl ? { url: signed.signedUrl, expiresAt: data.expires_at } : null;
}
