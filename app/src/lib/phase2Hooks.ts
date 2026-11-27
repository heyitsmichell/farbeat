// Phase 2 React hooks. Wire these in UI; data functions live in phase2Api.ts, pure logic in phase2.ts, profile in profile.ts.
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from './AppProvider';
import type { Profile } from './data';
import { qk, onCoupleEvent } from '../sync/realtime';
import { subscribeOnline, type OnlineState } from '../sync/presence';
import {
  applyReaction, bothOnline, parseFelt, parseHug, pickLastFelt, splitReactions,
  type LastFelt, type ReactionMap, type ReactionType,
} from './phase2';
import {
  clearAnswerReaction, DEFAULT_PREFS, fetchAnswerReactions, fetchLastFelt, fetchMySharingPrefs, fetchTogetherDays,
  reactToAnswer, sendHug, updateSharingPrefs, type SharingPrefs,
} from './phase2Api';
import { deviceTimezone, fetchMyProfile, updateMyProfile, type ProfilePatch } from './profile';

const useIds = () => {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  return { userId: session?.user.id, coupleId: pair?.couple.id as string | undefined, pair };
};

/** { kind, id, feltAt } for my most recent sent tap/hug/heartbeat the partner felt; null if none. Live via `felt` broadcast. */
export function useLastFelt(): LastFelt | null {
  const { userId, coupleId } = useIds();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: coupleId ? qk.lastFelt(coupleId) : ['last-felt'],
    queryFn: () => fetchLastFelt(coupleId!, userId!),
    enabled: !!coupleId && !!userId,
  });
  useEffect(() => onCoupleEvent((ev, payload) => {
    if (ev !== 'felt' || !coupleId) return;
    const f = parseFelt(payload);
    if (!f || f.senderId !== userId) return;
    qc.setQueryData<LastFelt | null>(qk.lastFelt(coupleId), (old) => pickLastFelt(old ?? null, { kind: f.kind, id: f.id, feltAt: f.feltAt }));
  }), [coupleId, userId, qc]);
  return q.data ?? null;
}

export type IncomingTouch = { kind: 'heart' | 'hug'; id: string; senderId: string; receivedAt: number };
/** Latest live tap/hug from my partner (foreground broadcasts). Call dismiss() after showing; call ackFelt('tap', touch.id) when shown. */
export function useIncomingTouches(): { touch: IncomingTouch | null; dismiss: () => void } {
  const { userId } = useIds();
  const [touch, setTouch] = useState<IncomingTouch | null>(null);
  useEffect(() => onCoupleEvent((ev, payload) => {
    if (ev !== 'tap' && ev !== 'hug') return;
    const p = payload as { sender_id?: string; client_id?: string } | null;
    const h = ev === 'hug' ? parseHug(payload) : null;
    const senderId = h?.senderId ?? p?.sender_id;
    const id = h?.clientId ?? p?.client_id;
    if (!senderId || !id || senderId === userId) return;
    setTouch({ kind: ev === 'hug' ? 'hug' : 'heart', id, senderId, receivedAt: Date.now() });
  }), [userId]);
  return { touch, dismiss: useCallback(() => setTouch(null), []) };
}

/** Returns sendHug(): queues an offline-safe idempotent hug and refreshes days-together. Rejects only if enqueue fails; use friendlyError. */
export function useSendHug(): () => Promise<void> {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  return useCallback(async () => {
    await sendHug();
    if (!coupleId) return;
    const inv = () => qc.invalidateQueries({ queryKey: qk.togetherDays(coupleId) });
    void inv(); setTimeout(inv, 2000);
  }, [coupleId, qc]);
}

/** Reactions for one prompt: answerId -> reactorId -> reaction. Live via `answer_reaction`. Read with splitReactions(reactions, answerId, myId). */
export function useAnswerReactions(couplePromptId: string | undefined): { reactions: ReactionMap; isLoading: boolean } {
  const { coupleId } = useIds();
  const q = useQuery({
    queryKey: coupleId && couplePromptId ? qk.reactions(coupleId, couplePromptId) : ['reactions'],
    queryFn: () => fetchAnswerReactions(couplePromptId!),
    enabled: !!coupleId && !!couplePromptId,
  });
  return { reactions: q.data ?? {}, isLoading: q.isLoading };
}

/** Optimistic react/clear. Reject (after rollback) with the RPC error; show friendlyError(e) (NOT_REVEALED / CANNOT_REACT_OWN mapped). */
export function useAnswerReactionActions(couplePromptId: string | undefined) {
  const { userId, coupleId } = useIds();
  const qc = useQueryClient();
  const key = coupleId && couplePromptId ? qk.reactions(coupleId, couplePromptId) : null;
  const run = useMutation({
    mutationFn: ({ answerId, reaction }: { answerId: string; reaction: ReactionType | null }) =>
      reaction ? reactToAnswer(answerId, reaction) : clearAnswerReaction(answerId),
    onMutate: async ({ answerId, reaction }) => {
      if (!key || !userId) return { prev: undefined as ReactionMap | undefined };
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ReactionMap>(key);
      qc.setQueryData<ReactionMap>(key, applyReaction(prev, answerId, userId, reaction));
      return { prev };
    },
    onError: (_e, _v, ctx) => { if (key && ctx) qc.setQueryData(key, ctx.prev); },
    onSettled: () => { if (coupleId) qc.invalidateQueries({ queryKey: qk.togetherDays(coupleId) }); },
  });
  return {
    react: (answerId: string, reaction: ReactionType) => run.mutateAsync({ answerId, reaction }),
    clear: (answerId: string) => run.mutateAsync({ answerId, reaction: null }),
    pending: run.isPending,
  };
}
export { splitReactions };

/** Cumulative days with any interaction; undefined while loading/unpaired. Refetches on foreground and after interactions. */
export function useTogetherDays(): number | undefined {
  const { coupleId } = useIds();
  const q = useQuery({ queryKey: coupleId ? qk.togetherDays(coupleId) : ['together-days'], queryFn: fetchTogetherDays, enabled: !!coupleId });
  const { refetch } = q;
  useEffect(() => {
    if (!coupleId) return;
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void refetch(); });
    return () => sub.remove();
  }, [coupleId, refetch]);
  return q.data;
}

/** My sharing flags (default true while loading). */
export function useMySharingPrefs(): SharingPrefs & { isLoading: boolean } {
  const { userId } = useIds();
  const q = useQuery({ queryKey: ['sharing-prefs', userId], queryFn: () => fetchMySharingPrefs(userId!), enabled: !!userId });
  return { ...DEFAULT_PREFS, ...(q.data ?? {}), isLoading: q.isLoading };
}

/** Returns update({ share_felt_receipts?, share_presence? }) with optimistic cache + rollback by refetch. */
export function useUpdateSharingPrefs() {
  const { userId } = useIds();
  const qc = useQueryClient();
  return useCallback(async (patch: Partial<SharingPrefs>) => {
    qc.setQueryData<SharingPrefs>(['sharing-prefs', userId], (o) => ({ ...DEFAULT_PREFS, ...(o ?? {}), ...patch }));
    try { await updateSharingPrefs(patch); } finally { qc.invalidateQueries({ queryKey: ['sharing-prefs', userId] }); }
  }, [userId, qc]);
}

/** True only when both partners are on the couple channel AND both have share_presence on. */
export function usePartnerOnline(): boolean {
  const { pair } = useIds();
  const prefs = useMySharingPrefs();
  const [o, setO] = useState<OnlineState>({ partnerPresent: false, mePresent: false });
  useEffect(() => subscribeOnline(setO), []);
  return bothOnline({ meShare: prefs.share_presence, partnerShare: pair?.partner?.share_presence !== false, partnerPresent: o.partnerPresent, mePresent: o.mePresent });
}

// ---- own profile
/** My own profile row (same Profile type; includes share_* flags). */
export function useMyProfile() {
  const { userId } = useIds();
  return useQuery({ queryKey: ['my-profile', userId], queryFn: () => fetchMyProfile(userId!), enabled: !!userId });
}

/** Returns update(patch): writes own profile (coords rounded to 1 decimal), invalidates my profile + couple/partner queries. */
export function useUpdateMyProfile() {
  const { userId } = useIds();
  const qc = useQueryClient();
  return useCallback(async (patch: ProfilePatch) => {
    await updateMyProfile(patch);
    qc.invalidateQueries({ queryKey: ['my-profile', userId] });
    qc.invalidateQueries({ queryKey: ['my-couple'] });
    qc.invalidateQueries({ queryKey: ['couple'] });
  }, [userId, qc]);
}

/** On mount and each foreground, set profiles.timezone to the device zone when it differs. Silent on failure. */
export function useSyncDeviceTimezone(): void {
  const { userId } = useIds();
  const { data: profile } = useMyProfile();
  const update = useUpdateMyProfile();
  const current = (profile as Profile | null | undefined)?.timezone;
  const [fg, setFg] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setFg((n) => n + 1); });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!userId || !profile) return;
    const tz = deviceTimezone();
    if (tz && tz !== current) update({ timezone: tz }).catch(() => {});
  }, [userId, profile, current, fg]); // eslint-disable-line react-hooks/exhaustive-deps
}
