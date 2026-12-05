// R15-40 (QA-B04 regression): onlineManager is wired to NetInfo (QA-O59), so a query that starts while offline is PAUSED:
// status 'pending', fetchStatus 'paused', isLoading false, isError false. Screens that checked only isLoading / isError fell
// through to their empty state ("No more date ideas", "No letters yet", "Letter not found") while simply offline.
// A paused query resumes by itself when the connection returns, so the copy needs no retry button.

export const OFFLINE_TEXT = 'You’re offline. This will show up once you’re connected again.';

/** True when the query has nothing to show yet because it is waiting for the network. */
export function offlineNoData(q: { data: unknown; fetchStatus: string } | null | undefined): boolean {
  return !!q && q.data === undefined && q.fetchStatus === 'paused';
}
