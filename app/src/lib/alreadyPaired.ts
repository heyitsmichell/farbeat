import type { QueryClient } from '@tanstack/react-query';
import { errorCode } from './errors';

type Pair = { couple: { status: string } } | null | undefined;

/**
 * The partner joined while this phone was not looking: the server says ALREADY_PAIRED before the app knows (QA-P2-285).
 * Looks the couple up again. True when it is active: the root gate then moves on to Today, so there is no error to show.
 */
export async function partnerJustJoined(qc: QueryClient, e: unknown): Promise<boolean> {
  if (errorCode(e) !== 'ALREADY_PAIRED') return false;
  await qc.refetchQueries({ queryKey: ['my-couple'] });
  return qc.getQueriesData<Pair>({ queryKey: ['my-couple'] }).some(([, pair]) => pair?.couple.status === 'active');
}
