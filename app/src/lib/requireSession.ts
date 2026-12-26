// Offline with an expired token supabase-js sends the anon key instead. A query must fail then, never come back empty:
// empty reads as "no couple" or "no profile" (pair page, setup, widgets wiped).
import { NO_SESSION } from '../sync/outbox';
import { supabase } from './supabase';

const WAIT_MS = 4000; // getSession retries the refresh for about 30 s: the error screen must not wait that long

/** Throws a plain (retryable) error unless there is a session right now. */
export async function requireSession(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([supabase.auth.getSession(), new Promise<null>((r) => { timer = setTimeout(() => r(null), WAIT_MS); })]);
    if (!res?.data.session) throw new Error(NO_SESSION);
  } finally {
    clearTimeout(timer);
  }
}
