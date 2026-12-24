// The open visit and its items, plus what every visit screen needs to know about the two people.
import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from './AppProvider';
import { useMyProfile } from './phase2Hooks';
import { placeFromTz } from './place';
import { getVisit } from './visitApi';
import { getFund } from './fundApi';
import { qk } from '../sync/realtime';
import { profileState, type Zones } from './visitLogic';

export function useVisit() {
  const { data: pair } = useMyCouple();
  const coupleId = pair?.couple.id;
  return useQuery({
    queryKey: qk.visit(coupleId ?? ''),
    queryFn: getVisit,
    enabled: !!coupleId,
    networkMode: 'always', // offline must surface as an error, never as "no visit" (QA-O59)
    retry: 1,
  });
}

export function useFund() {
  const coupleId = useMyCouple().data?.couple.id;
  return useQuery({ queryKey: qk.fund(coupleId ?? ''), queryFn: getFund, enabled: !!coupleId, networkMode: 'always', retry: 1 });
}

export function usePutFundCache() {
  const qc = useQueryClient(); const coupleId = useMyCouple().data?.couple.id;
  return useCallback(async (view: import('./fundApi').FundView) => {
    const key = qk.fund(coupleId ?? '');
    await qc.cancelQueries({ queryKey: key });
    qc.setQueryData(key, view);
  }, [qc, coupleId]);
}

/** After our own write: the visit, and the couple row that Today, the widget and the Live Activity read. */
export function useRefreshVisit() {
  const qc = useQueryClient();
  const coupleId = useMyCouple().data?.couple.id;
  return useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: qk.visit(coupleId ?? '') }),
      qc.invalidateQueries({ queryKey: ['my-couple'] }),
    ]);
  }, [qc, coupleId]);
}

export function usePeople() {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const { data: me, isError, fetchStatus, refetch } = useMyProfile();
  const profile = profileState(me, isError, fetchStatus);
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const zones: Zones = { mine: me?.timezone || device, theirs: pair?.partner?.timezone || me?.timezone || device };
  const partner = pair?.partner?.display_name || null;
  return {
    pair, zones, partner,
    myId: session?.user.id ?? '',
    /** True once both time zones can be trusted. */
    ready: !!pair && profile === 'ready',
    profileFailed: profile === 'failed',
    profileBusy: fetchStatus === 'fetching',
    retryProfile: refetch,
    myCity: placeFromTz(zones.mine) || 'You',
    theirCity: placeFromTz(zones.theirs) || partner || 'Your person',
  };
}

export function useNow(everyMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), everyMs); return () => clearInterval(t); }, [everyMs]);
  return now;
}
