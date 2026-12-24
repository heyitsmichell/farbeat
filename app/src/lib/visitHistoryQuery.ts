// The visit history query, shared by the history page and a past visit's memories so both read one cache.
import { useQuery } from '@tanstack/react-query';
import { useMyCouple } from './AppProvider';
import { useProStatus } from './pro';
import { getVisitHistory } from './visitHistory';
import { qk } from '../sync/realtime';

export function useVisitHistory() {
  const coupleId = useMyCouple().data?.couple.id;
  const { pro, known } = useProStatus();
  const q = useQuery({
    // Under the visit key, so visit_updated refreshes it. Pro is part of it: the server sends more to Pro couples.
    queryKey: [...qk.visit(coupleId ?? ''), 'history', pro],
    queryFn: getVisitHistory,
    enabled: !!coupleId,
    networkMode: 'always', // offline must surface as an error, never as an empty list
    retry: 1,
  });
  return { q, coupleId, pro, known };
}
