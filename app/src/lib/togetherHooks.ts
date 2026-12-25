// v2 "Together" React hooks. Data in togetherApi.ts, pure logic in together.ts. Broadcast invalidation lives in sync/realtime.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from './AppProvider';
import { newId } from './data';
import { qk, onCoupleEvent } from '../sync/realtime';
import * as api from './togetherApi';
import {
  callBoard, clockOffset, countdownView, isOpenRitual, parseWatchCountdown, sortWatch,
  type CallBoard, type CountdownView, type RitualKind, type RitualSession, type WatchStatus,
} from './together';

const useIds = () => {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  return { userId: session?.user.id, coupleId: pair?.couple.id as string | undefined, partner: pair?.partner };
};
const KEY_OFF = ['together-off'] as const;

/** One client id per user intent: stable across retries of the same send, fresh after it succeeds (C-15). */
export function useIntentId() {
  const ref = useRef<string | null>(null);
  const take = useCallback(() => (ref.current ??= newId()), []);
  const reset = useCallback(() => { ref.current = null; }, []);
  return { take, reset };
}

/** Like useIntentId, but a changed input gets a new id. `done` says the server already has a finished item under it. */
export function useInputIntentId() {
  const ref = useRef<{ key: string; id: string } | null>(null);
  const take = useCallback((input: unknown, done?: (id: string) => boolean) => {
    const key = JSON.stringify(input);
    if (ref.current?.key !== key || done?.(ref.current.id)) ref.current = { key, id: newId() };
    return ref.current.id;
  }, []);
  const reset = useCallback(() => { ref.current = null; }, []);
  return { take, reset };
}

/** Re-render every `ms` while `on`. */
export function useTick(ms: number, on = true): number {
  const [t, setT] = useState(Date.now());
  useEffect(() => { if (!on) return; const i = setInterval(() => setT(Date.now()), ms); return () => clearInterval(i); }, [ms, on]);
  return t;
}

// ---- call proposals
export function useCallProposals() {
  const { coupleId, userId } = useIds();
  const q = useQuery({ queryKey: coupleId ? qk.callProposals(coupleId) : KEY_OFF, queryFn: api.fetchCallProposals, enabled: !!coupleId });
  const now = useTick(30_000);
  const board: CallBoard = useMemo(() => (userId ? callBoard(q.data ?? [], userId, new Date(now)) : { incoming: null, mine: null, accepted: null }), [q.data, userId, now]);
  return { proposals: q.data ?? [], board, isLoading: q.isLoading, refetch: q.refetch };
}
export function useCallActions() {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  const refresh = () => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.callProposals(coupleId) }); };
  const intent = useIntentId();
  const propose = useMutation({ mutationFn: (v: { at: Date; note: string | null; clientId?: string }) => api.proposeCall(v.clientId ?? intent.take(), v.at, v.note), onSuccess: () => { intent.reset(); refresh(); } });
  const respond = useMutation({ mutationFn: (v: { id: string; status: 'accepted' | 'declined' }) => api.respondCall(v.id, v.status), onSuccess: refresh });
  const cancel = useMutation({ mutationFn: (id: string) => api.cancelCall(id), onSuccess: refresh });
  return {
    propose: (at: Date, note: string | null) => propose.mutateAsync({ at, note }),
    respond: (id: string, status: 'accepted' | 'declined') => respond.mutateAsync({ id, status }),
    cancel: (id: string) => cancel.mutateAsync(id),
    busy: propose.isPending || respond.isPending || cancel.isPending,
  };
}

// ---- watch list + countdown
export function useWatchItems() {
  const { coupleId } = useIds();
  const q = useQuery({ queryKey: coupleId ? qk.watchItems(coupleId) : KEY_OFF, queryFn: api.fetchWatchItems, enabled: !!coupleId });
  const items = useMemo(() => sortWatch(q.data ?? []), [q.data]);
  return { items, isLoading: q.isLoading, isError: q.isError, refetch: q.refetch };
}
export function useWatchActions() {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  const refresh = () => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.watchItems(coupleId) }); };
  const intent = useIntentId();
  const add = useMutation({ mutationFn: (v: { title: string; note: string | null }) => api.addWatchItem(intent.take(), v.title, v.note), onSuccess: () => { intent.reset(); refresh(); } });
  const update = useMutation({ mutationFn: (v: { id: string; status?: WatchStatus; note?: string; position?: number }) => api.updateWatchItem(v.id, v), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.removeWatchItem(id), onSuccess: refresh });
  return {
    add: (title: string, note: string | null = null) => add.mutateAsync({ title, note }),
    update: (id: string, patch: { status?: WatchStatus; note?: string; position?: number }) => update.mutateAsync({ id, ...patch }),
    remove: (id: string) => remove.mutateAsync(id),
    busy: add.isPending || update.isPending || remove.isPending,
  };
}

export type ActiveCountdown = { itemId: string; startsAtMs: number; offsetMs: number; startedBy: string };
/**
 * Synced 3-2-1. `start(itemId)` calls the RPC on this phone; the partner's phone gets `watch_countdown`.
 * `view` is recomputed on a 100 ms tick against the server clock estimate; `onTick` fires once per 3/2/1/Play.
 */
export function useWatchCountdown(onStep?: (step: 3 | 2 | 1 | 0) => void) {
  const { userId } = useIds();
  const [active, setActive] = useState<ActiveCountdown | null>(null);
  useEffect(() => onCoupleEvent((ev, payload) => {
    if (ev !== 'watch_countdown') return;
    const c = parseWatchCountdown(payload);
    if (!c || c.startedBy === userId) return; // mine is set from the RPC reply
    const startsAtMs = Date.parse(c.startsAt);
    setActive({ itemId: c.itemId, startsAtMs, offsetMs: clockOffset(startsAtMs, Date.now()), startedBy: c.startedBy });
  }), [userId]);
  const start = useCallback(async (itemId: string) => {
    const r = await api.startWatchCountdown(itemId);
    const startsAtMs = Date.parse(r.startsAt);
    setActive({ itemId, startsAtMs, offsetMs: clockOffset(startsAtMs, r.sentMs, r.recvMs), startedBy: userId ?? '' });
  }, [userId]);
  const now = useTick(100, !!active);
  const view: CountdownView | null = useMemo(() => (active ? countdownView(active.startsAtMs, now, active.offsetMs) : null), [active, now]);
  const stepKey = view && (view.phase === 'count' ? view.n : view.phase === 'play' ? 0 : -1);
  useEffect(() => { if (stepKey !== null && stepKey !== undefined && stepKey >= 0) onStep?.(stepKey as 3 | 2 | 1 | 0); }, [stepKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view?.phase === 'done') setActive(null); }, [view?.phase]);
  return { active, view, start, dismiss: useCallback(() => setActive(null), []) };
}

// ---- rituals
export function useLatestRitual(): { ritual: RitualSession | null; isLoading: boolean } {
  const { coupleId } = useIds();
  const q = useQuery({ queryKey: coupleId ? qk.ritual(coupleId) : KEY_OFF, queryFn: api.fetchLatestRitual, enabled: !!coupleId });
  return { ritual: q.data ?? null, isLoading: q.isLoading };
}
/** The open session (not ended, under 6 h), else null. */
export function useOpenRitual(): RitualSession | null {
  const { ritual } = useLatestRitual();
  return ritual && isOpenRitual(ritual, Date.now()) ? ritual : null;
}
export function useRitualActions() {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  const refresh = () => { if (coupleId) { void qc.invalidateQueries({ queryKey: qk.ritual(coupleId) }); void qc.invalidateQueries({ queryKey: qk.cargo(coupleId) }); } };
  const intent = useIntentId();
  const start = useMutation({ mutationFn: (kind: RitualKind) => api.startRitual(intent.take(), kind), onSuccess: () => { intent.reset(); refresh(); } });
  const join = useMutation({ mutationFn: (id: string) => api.joinRitual(id), onSuccess: refresh });
  const end = useMutation({ mutationFn: (id: string) => api.endRitual(id), onSuccess: refresh });
  return {
    start: (kind: RitualKind) => start.mutateAsync(kind),
    join: (id: string) => join.mutateAsync(id),
    end: (id: string) => end.mutateAsync(id),
    busy: start.isPending || join.isPending || end.isPending,
  };
}

// ---- missions
export function useMyMission() {
  const { coupleId } = useIds();
  return useQuery({ queryKey: coupleId ? qk.myMission(coupleId) : KEY_OFF, queryFn: api.getMyMission, enabled: !!coupleId });
}
export function usePartnerMission() {
  const { coupleId } = useIds();
  return useQuery({ queryKey: coupleId ? qk.partnerMission(coupleId) : KEY_OFF, queryFn: api.getPartnerMissionStatus, enabled: !!coupleId });
}
export function useMissionActions() {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  const refresh = () => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.myMission(coupleId) }); };
  const swap = useMutation({ mutationFn: api.swapMission, onSuccess: refresh });
  const complete = useMutation({ mutationFn: api.completeMission, onSuccess: refresh });
  return { swap: () => swap.mutateAsync(), complete: () => complete.mutateAsync(), busy: swap.isPending || complete.isPending };
}

// ---- likes + wishlist
export function useLikesProfiles() {
  const { coupleId } = useIds();
  return useQuery({ queryKey: coupleId ? qk.likes(coupleId) : KEY_OFF, queryFn: api.fetchLikesProfiles, enabled: !!coupleId });
}
export function useSaveLikes() {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (v: { sizes: Record<string, string>; alwaysYes: string; idealDate: string }) => api.setLikesProfile(v.sizes, v.alwaysYes, v.idealDate),
    onSuccess: () => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.likes(coupleId) }); },
  });
  return { save: (v: { sizes: Record<string, string>; alwaysYes: string; idealDate: string }) => m.mutateAsync(v), busy: m.isPending };
}
/** Wishes for `ownerId` (me or partner). For the partner's list, `claimed_by_me` is live; for mine it is always false. */
export function useWishes(ownerId: string | undefined) {
  const { coupleId } = useIds();
  return useQuery({ queryKey: coupleId && ownerId ? qk.wishes(coupleId, ownerId) : KEY_OFF, queryFn: () => api.fetchWishItems(ownerId!), enabled: !!coupleId && !!ownerId });
}
export function useWishActions() {
  const { coupleId, userId } = useIds();
  const qc = useQueryClient();
  const refresh = () => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.wishes(coupleId) }); };
  const intent = useIntentId();
  const add = useMutation({ mutationFn: (text: string) => api.addWish(intent.take(), userId!, coupleId!, text), onSuccess: () => { intent.reset(); refresh(); } });
  const edit = useMutation({ mutationFn: (v: { id: string; text: string }) => api.updateWish(v.id, v.text), onSuccess: refresh });
  const del = useMutation({ mutationFn: (id: string) => api.deleteWish(id), onSuccess: refresh });
  const claim = useMutation({ mutationFn: (v: { id: string; on: boolean }) => (v.on ? api.claimWish(v.id) : api.unclaimWish(v.id)), onSuccess: refresh });
  return {
    add: (text: string) => add.mutateAsync(text),
    edit: (id: string, text: string) => edit.mutateAsync({ id, text }),
    remove: (id: string) => del.mutateAsync(id),
    claim: (id: string, on: boolean) => claim.mutateAsync({ id, on }),
    busy: add.isPending || edit.isPending || del.isPending || claim.isPending,
  };
}

// ---- sleep together, voice, doodle
export function useSleepSessions(limit = 30) {
  const { coupleId } = useIds();
  return useQuery({ queryKey: coupleId ? qk.sleepSessions(coupleId) : KEY_OFF, queryFn: () => api.fetchSleepSessions(limit), enabled: !!coupleId });
}
/** Queues a sleep session through the outbox (offline-safe). */
export const useLogSleep = () => useCallback((s: Date, e: Date, both: boolean) => api.queueSleepSession(s, e, both), []);

export function useVoices() {
  const { coupleId } = useIds();
  return useQuery({ queryKey: coupleId ? qk.voices(coupleId) : KEY_OFF, queryFn: () => api.fetchVoices(10), enabled: !!coupleId });
}
export function useVoiceActions() {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  const played = useMutation({ networkMode: 'online', mutationFn: (id: string) => api.markVoicePlayed(id), onSuccess: () => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.voices(coupleId) }); } });
  return {
    /** Offline-safe: upload the m4a first, then queue the RPC with its storage path. */
    queue: (path: string, durationMs: number) => api.queueMorningVoice(path, durationMs),
    markPlayed: (id: string) => played.mutateAsync(id),
  };
}

export function useLatestDoodle() {
  const { coupleId } = useIds();
  return useQuery({ queryKey: coupleId ? qk.doodle(coupleId) : KEY_OFF, queryFn: api.latestDoodleForMe, enabled: !!coupleId });
}
export function useSendDoodle() {
  return useCallback((a: api.DoodleInput) => api.queueDoodle(a), []);
}
