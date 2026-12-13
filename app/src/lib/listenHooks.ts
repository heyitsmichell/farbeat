import { useLayoutEffect, useRef } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useMyCouple } from './AppProvider';
import { fetchListenDate, fetchListenQueue } from './listenApi';
import type { ListenRoomData } from './listen';

export const listenQk = {
  queue: ['listen-queue'] as const,
  queueFor: (coupleId: string) => ['listen-queue', coupleId] as const,
  date: ['listen-date'] as const,
  dateFor: (coupleId: string) => ['listen-date', coupleId] as const,
};

export async function updateListenNextPick(queryClient: QueryClient, coupleId: string, nextPick: string) {
  const key = listenQk.queueFor(coupleId);
  await queryClient.cancelQueries({ queryKey: key });
  queryClient.setQueryData<ListenRoomData>(key, current => current ? { ...current, nextPick } : current);
  queryClient.setQueryData<ListenRoomData>(listenQk.queue, current => current ? { ...current, nextPick } : current);
}

export function useListenQueue() {
  const { data: pair } = useMyCouple();
  const coupleId = pair?.couple.id;
  const queryClient = useQueryClient();
  const coupleIdRef = useRef(coupleId);
  coupleIdRef.current = coupleId;
  const query = useQuery({
    queryKey: listenQk.queueFor(coupleId ?? ''),
    queryFn: async () => {
      const data = await fetchListenQueue(coupleId!);
      if (coupleIdRef.current === coupleId) queryClient.setQueryData(listenQk.queue, data);
      return data;
    },
    enabled: !!coupleId,
  });
  // The room reads the refetched queue by the root key; keep that exact-key cache in sync.
  useLayoutEffect(() => {
    if (coupleId && query.data) queryClient.setQueryData(listenQk.queue, query.data);
    else queryClient.removeQueries({ queryKey: listenQk.queue, exact: true });
  }, [coupleId, query.data, queryClient]);
  // Refreshed by the shared couple channel (sync/realtime.ts keysFor 'listen_queue').
  return { data: query.data, isLoading: query.isLoading, refetch: () => { void query.refetch(); } };
}

/** `pollMs`: optional refresh interval, for a screen that stays open while the partner may change the date. */
export function useListenDate(pollMs?: number) {
  const { data: pair } = useMyCouple();
  const coupleId = pair?.couple.id;
  const query = useQuery({ queryKey: listenQk.dateFor(coupleId ?? ''), queryFn: () => fetchListenDate(coupleId!), enabled: !!coupleId, refetchInterval: pollMs });
  return { data: query.data, error: query.error, isLoading: query.isLoading, isError: query.isError, refetch: () => query.refetch() };
}
