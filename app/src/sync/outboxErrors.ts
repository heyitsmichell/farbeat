// Classifies a Supabase/PostgREST failure for the outbox (C-04). Pure, so it is unit-tested without the SDK.
import { OutboxSendError } from './outbox';

export type SendVerdict = 'success' | 'permanent' | 'transient';
type ErrLike = { code?: string | null; message?: string | null; details?: string | null } | null | undefined;

const BUSINESS = /(NOT_PAIRED|INVALID_SESSION|RATE_LIMITED|NOT_AUTHORIZED|ID_CONFLICT|LIST_FULL|INVALID_[A-Z_]+)/;

export function classifySendError(error: ErrLike, status?: number | null): SendVerdict {
  const code = error?.code ?? '';
  const msg = `${error?.message ?? ''} ${error?.details ?? ''}`;
  if (code === '23505') return 'success'; // duplicate: an earlier send already landed (idempotent replay)
  if (code === '42501' || code.startsWith('22')) return 'permanent'; // RLS denial, bad data
  if (code === 'P0001' && BUSINESS.test(msg)) return 'permanent'; // business rule in a SQL function
  // 401 is left transient on purpose: an expired JWT refreshes and the next flush succeeds.
  if (typeof status === 'number' && status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429) return 'permanent';
  return 'transient';
}

/** Throws the right typed error for a failed response; returns normally when the row should count as sent. */
export function throwForError(error: ErrLike, status?: number | null): void {
  if (!error) return;
  const verdict = classifySendError(error, status);
  if (verdict === 'success') return;
  throw new OutboxSendError(error.message ?? 'send failed', verdict === 'permanent', error.code ?? undefined);
}
