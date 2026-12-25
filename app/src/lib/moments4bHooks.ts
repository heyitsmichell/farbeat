// Phase 4b "Moments" React hooks. Data in moments4bApi.ts, pure logic in moments4b.ts.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useAuth, useMyCouple } from './AppProvider';
import { newId } from './data';
import { useInputIntentId } from './togetherHooks';
import { qk, onCoupleEvent } from '../sync/realtime';
import { playPattern } from '../../modules/couple-haptics';
import {
  DEFAULT_HEART, groupCargo, openRounds, parseCargoEarned, parseTouch, patternToEvents,
  type CargoItem, type GameRound, type IncomingTouchEvent, type Pulse, type TouchPattern,
} from './moments4b';
import {
  cancelGuessRound, deleteTouchPattern, fetchCargo, fetchGameQuestions, fetchGameRounds, fetchTouchPatterns,
  saveTouchPattern, sendTouch, startGuessRound, submitGuess,
} from './moments4bApi';

const useIds = () => {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  return { userId: session?.user.id, coupleId: pair?.couple.id as string | undefined, partner: pair?.partner };
};

/** Feel a pattern: native waveform when available, else timed light impacts. */
export function playTouchPattern(p: Pulse[]): void {
  const events = patternToEvents(p);
  if (playPattern(events)) return;
  events.forEach((e) => setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}), e.t_ms));
}
export { DEFAULT_HEART };

// ---- touches
export function useTouchPatterns() {
  const { coupleId } = useIds();
  return useQuery({ queryKey: coupleId ? qk.touchPatterns(coupleId) : ['touch-patterns'], queryFn: () => fetchTouchPatterns(coupleId!), enabled: !!coupleId, refetchInterval: 10_000 }); // QA-E01: no broadcast for pattern saves, so poll while the screen is open
}

export function useTouchPatternActions() {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  const done = () => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.touchPatterns(coupleId) }); };
  const intent = useInputIntentId();
  const save = useMutation({
    mutationFn: ({ id, name, color, pattern }: { id?: string; name: string; color: string; pattern: Pulse[] }) => saveTouchPattern(id ?? intent.take([name, color, pattern]), name, color, pattern),
    onSuccess: () => { intent.reset(); done(); },
  });
  const del = useMutation({ mutationFn: (id: string) => deleteTouchPattern(id), onSuccess: done });
  return {
    save: (v: { id?: string; name: string; color: string; pattern: Pulse[] }) => save.mutateAsync(v),
    remove: (id: string) => del.mutateAsync(id),
    busy: save.isPending || del.isPending,
  };
}

/** Returns send(patternId | null): queues an idempotent touch through the outbox. */
export function useSendTouch(): (patternId: string | null) => Promise<string> {
  return useCallback((patternId) => sendTouch(patternId), []);
}

/** Latest touch from my partner (foreground broadcast). Plays it as haptics once. */
export function useIncomingTouch(): { touch: IncomingTouchEvent | null; dismiss: () => void } {
  const { userId } = useIds();
  const [touch, setTouch] = useState<IncomingTouchEvent | null>(null);
  useEffect(() => onCoupleEvent((ev, payload) => {
    if (ev !== 'touch') return;
    const t = parseTouch(payload);
    if (!t || t.senderId === userId) return;
    playTouchPattern(t.pattern);
    setTouch(t);
  }), [userId]);
  return { touch, dismiss: useCallback(() => setTouch(null), []) };
}

// ---- cargo
export function useCargo() {
  const { coupleId } = useIds();
  const q = useQuery({ queryKey: coupleId ? qk.cargo(coupleId) : ['cargo'], queryFn: fetchCargo, enabled: !!coupleId });
  const items: CargoItem[] = q.data ?? [];
  const groups = useMemo(() => groupCargo(items), [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return { items, groups, isLoading: q.isLoading, isError: q.isError };
}

/** Newest `cargo_earned` broadcast, for a toast. */
export function useCargoEarned(): { earned: { id: string; kind: string; reason: string | null } | null; dismiss: () => void } {
  const [earned, setEarned] = useState<{ id: string; kind: string; reason: string | null } | null>(null);
  useEffect(() => onCoupleEvent((ev, payload) => {
    if (ev !== 'cargo_earned') return;
    const c = parseCargoEarned(payload);
    if (c) setEarned({ id: c.id, kind: c.kind, reason: c.reason });
  }), []);
  return { earned, dismiss: useCallback(() => setEarned(null), []) };
}

// ---- guess my answer
export function useGameRounds() {
  const { coupleId, userId } = useIds();
  const q = useQuery({ queryKey: coupleId ? qk.gameRounds(coupleId) : ['game-rounds'], queryFn: () => fetchGameRounds(30), enabled: !!coupleId });
  const rounds: GameRound[] = q.data ?? [];
  const open = useMemo(() => (userId ? openRounds(rounds, userId) : { mine: null, theirs: null }), [q.data, userId]); // eslint-disable-line react-hooks/exhaustive-deps
  return { rounds, mine: open.mine, theirs: open.theirs, isLoading: q.isLoading, refetch: q.refetch };
}

export function useGameQuestions() {
  return useQuery({ queryKey: ['game-questions'], queryFn: fetchGameQuestions, staleTime: Infinity });
}

export function useGameActions() {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  const refresh = () => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.gameRounds(coupleId) }); };
  const intent = useInputIntentId();
  const start = useMutation({ mutationFn: (a: Parameters<typeof startGuessRound>[0]) => startGuessRound(a), onSuccess: () => { intent.reset(); refresh(); } });
  // A round already in the list reached the server, so asking the same thing again is a new round.
  const landed = (id: string) => !!coupleId && !!qc.getQueryData<GameRound[]>(qk.gameRounds(coupleId))?.some((r) => r.id === id);
  const guess = useMutation({ mutationFn: ({ roundId, choice }: { roundId: string; choice: number }) => submitGuess(roundId, choice), onSuccess: refresh });
  const cancel = useMutation({ mutationFn: (roundId: string) => cancelGuessRound(roundId), onSuccess: refresh });
  return {
    /** A retry of the same question reuses its client id, so it cannot make a second round. */
    start: (a: { choice: number; clientId?: string } & ({ questionId: string } | { custom: string; options: string[] })) => start.mutateAsync({ ...a, clientId: a.clientId ?? intent.take({ ...a, clientId: undefined }, landed) }),
    guess: (roundId: string, choice: number) => guess.mutateAsync({ roundId, choice }),
    cancel: (roundId: string) => cancel.mutateAsync(roundId),
    busy: start.isPending || guess.isPending || cancel.isPending,
  };
}

export type { TouchPattern };
