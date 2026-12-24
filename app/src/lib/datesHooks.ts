// Date night queries and the two optimistic writes. Everything sits under qk.dates, so `dates_updated` refreshes it.
import { useCallback, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMyCouple } from './AppProvider';
import { getBucket, getDateKit, getDateNights, getPastDates, likeDateKit, setDatePrep, type DateKitDetail, type DateNights } from './datesApi';
import { DATE_NIGHTS_LIVE, withDone, withLiked } from './dates';
import { friendlyError } from './errors';
import { qk } from '../sync/realtime';

export const kitKey = (coupleId: string, kitId: string) => [...qk.dates(coupleId), 'kit', kitId] as const;

export function useDateNights() {
  const coupleId = useMyCouple().data?.couple.id;
  return useQuery({
    queryKey: qk.dates(coupleId ?? ''),
    queryFn: getDateNights,
    enabled: DATE_NIGHTS_LIVE && !!coupleId,
    networkMode: 'always', // offline must surface as an error, never as an empty library (QA-O59)
    retry: 1,
  });
}

export function useDateKit(kitId: string) {
  const coupleId = useMyCouple().data?.couple.id;
  return useQuery({
    queryKey: kitKey(coupleId ?? '', kitId),
    queryFn: () => getDateKit(kitId),
    enabled: DATE_NIGHTS_LIVE && !!coupleId && !!kitId,
    networkMode: 'always',
    retry: 1,
  });
}

export const bucketKey = (coupleId: string) => [...qk.dates(coupleId), 'bucket'] as const;

export function useBucket() {
  const coupleId = useMyCouple().data?.couple.id;
  return useQuery({ queryKey: bucketKey(coupleId ?? ''), queryFn: getBucket, enabled: DATE_NIGHTS_LIVE && !!coupleId, networkMode: 'always', retry: 1 });
}

export function usePastDates() {
  const coupleId = useMyCouple().data?.couple.id;
  return useQuery({ queryKey: [...qk.dates(coupleId ?? ''), 'past'], queryFn: getPastDates, enabled: DATE_NIGHTS_LIVE && !!coupleId, networkMode: 'always', retry: 1 });
}

export function useRefreshDates() {
  const qc = useQueryClient();
  const coupleId = useMyCouple().data?.couple.id;
  return useCallback(() => qc.invalidateQueries({ queryKey: qk.dates(coupleId ?? '') }), [qc, coupleId]);
}

/** Optimistic like. A second press on the same date while one is in flight does nothing. */
export function useLike() {
  const qc = useQueryClient();
  const coupleId = useMyCouple().data?.couple.id ?? '';
  const refresh = useRefreshDates();
  const flying = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const like = useCallback(async (kitId: string, liked: boolean): Promise<{ matched: boolean; new_match: boolean } | null> => {
    if (flying.current.has(kitId)) return null;
    flying.current.add(kitId); setBusy(true); setError(null);
    const list = qk.dates(coupleId);
    const one = kitKey(coupleId, kitId);
    await Promise.all([qc.cancelQueries({ queryKey: list, exact: true }), qc.cancelQueries({ queryKey: one })]);
    const was = qc.getQueryData<DateNights>(list)?.kits.find((k) => k.id === kitId) ?? qc.getQueryData<DateKitDetail>(one);
    const put = (value: boolean | null, matched?: boolean) => {
      qc.setQueryData<DateNights>(list, (d) => d && withLiked(d, kitId, value, matched));
      qc.setQueryData<DateKitDetail>(one, (d) => d && { ...d, liked: value, matched: value === true ? matched ?? d.matched : false });
    };
    put(liked);
    try {
      const res = await likeDateKit(kitId, liked);
      put(liked, res.matched);
      return res;
    } catch (e) {
      if (was) put(was.liked, was.matched);
      setError(friendlyError(e));
      return null;
    } finally {
      flying.current.delete(kitId); setBusy(flying.current.size > 0);
      void refresh();
    }
  }, [qc, coupleId, refresh]);

  return { like, busy, error };
}

/** Optimistic tick on my own "Before" list. Only the tick that failed is rolled back. */
export function usePrep(kitId: string) {
  const qc = useQueryClient();
  const coupleId = useMyCouple().data?.couple.id ?? '';
  const flying = useRef(new Set<number>());
  const [error, setError] = useState<string | null>(null);

  const tick = useCallback(async (index: number, done: boolean) => {
    if (flying.current.has(index)) return;
    flying.current.add(index); setError(null);
    const key = kitKey(coupleId, kitId);
    await qc.cancelQueries({ queryKey: key });
    qc.setQueryData<DateKitDetail>(key, (d) => d && withDone(d, index, done));
    try {
      await setDatePrep(kitId, index, done);
    } catch (e) {
      qc.setQueryData<DateKitDetail>(key, (d) => d && withDone(d, index, !done));
      setError(friendlyError(e));
    } finally {
      flying.current.delete(index);
      if (!flying.current.size) void qc.invalidateQueries({ queryKey: key });
    }
  }, [qc, coupleId, kitId]);

  return { tick, error };
}
