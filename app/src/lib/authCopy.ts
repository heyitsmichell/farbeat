// Pure helpers for the email / code screens (QA-D02..D05): email validation and verifyOtp error mapping.
export const EMAIL_HINT = "That doesn't look like a full email. It needs a dot after the @, like sam@example.com.";
export const OTP_INVALID_MSG = "That code isn't right. Check the newest email from Farbeat, older codes stop working.";
export const OTP_EXPIRED_MSG = 'That code has expired or was already used. We can send you a fresh one.';

/** True for `name@host.tld`: one @, no spaces, and a dot after the @ with letters on both sides. */
export function isFullEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(raw.trim());
}

export type OtpErrorKind = 'invalid' | 'expired' | 'rate' | 'other';

/** Maps a Supabase verifyOtp error. Supabase answers `otp_expired` ("Token has expired or is invalid") for a mistyped code too,
 *  so the combined message counts as a wrong code; only an expired-only message offers a fresh one. */
export function otpErrorKind(err: { code?: string; status?: number; message?: string } | null | undefined): OtpErrorKind {
  if (!err) return 'other';
  const m = (err.message ?? '').toLowerCase();
  if (err.status === 429 || err.code === 'over_request_rate_limit' || err.code === 'over_email_send_rate_limit' || m.includes('rate limit') || m.includes('security purposes')) return 'rate';
  if (m.includes('invalid')) return 'invalid';
  if (err.code === 'otp_expired' || m.includes('expired') || m.includes('already used')) return 'expired';
  return 'other';
}

export function otpErrorCopy(kind: OtpErrorKind, fallback: string): string {
  if (kind === 'invalid') return OTP_INVALID_MSG;
  if (kind === 'expired') return OTP_EXPIRED_MSG;
  if (kind === 'rate') return 'Please wait a moment before trying again.';
  return fallback;
}
