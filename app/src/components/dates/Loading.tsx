// What a date screen shows before it has anything: skeleton, offline, or an error with a retry.
import { LoadingSkeleton, Body } from '../../ui';
import { InlineError } from '../InlineError';
import { useOffline } from '../OfflineBanner';
import { friendlyError } from '../../lib/errors';
import { OFFLINE_TEXT, offlineNoData } from '../../lib/queryState';

type Q = { data: unknown; error: unknown; isError: boolean; isFetching: boolean; fetchStatus: string; refetch: () => unknown };

/** Also sits above stale data when a refresh fails. */
export function QueryNotice({ q }: { q: Q }) {
  const offline = useOffline();
  if (offlineNoData(q)) return <Body muted>{OFFLINE_TEXT}</Body>;
  if (q.isError) return <InlineError message={offline && q.data === undefined ? OFFLINE_TEXT : friendlyError(q.error)} onRetry={() => void q.refetch()} busy={q.isFetching} />;
  return q.data === undefined ? <LoadingSkeleton rows={3} /> : null;
}
