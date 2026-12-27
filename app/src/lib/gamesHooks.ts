import { useEffect, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from './AppProvider';
import { qk } from '../sync/realtime';
import { supabase } from './supabase';
import { prefs as kv } from './mmkv';
import { savePrefs } from './prefsSync';
import { cancelGame, fetchForfeitCards, fetchGame, fetchGameMoves, fetchGamePrompts, gameMove, gameTally, getGames, getStories, keepHuntPhoto, ladderCheckWord, ladderSubmit, ladderToday, pickForfeit, startGame, twentySecret } from './gamesApi';
import { closeExpiredHunt, type GameKind, type GameRow } from './games';
import { useInputIntentId } from './togetherHooks';

export function useGames() { const { data: pair } = useMyCouple(); const id = pair?.couple.id; return useQuery({ queryKey: id ? qk.games(id) : ['games'], queryFn: () => getGames(), enabled: !!id, select: (rows) => rows.map((g) => closeExpiredHunt(g)) }); }
export function useGame(id: string) { const { data: pair } = useMyCouple(); return useQuery({ queryKey: pair ? qk.game(pair.couple.id, id) : ['game', id], queryFn: () => fetchGame(id), enabled: !!pair && !!id, refetchOnMount: 'always', select: (g) => g && closeExpiredHunt(g) }); }
export function useGameMoves(id: string) { const { data: pair } = useMyCouple(); return useQuery({ queryKey: pair ? qk.gameMoves(pair.couple.id, id) : ['game-moves', id], queryFn: () => fetchGameMoves(id), enabled: !!pair && !!id, refetchOnMount: 'always' }); }
export function useGameTally() { const { data: pair } = useMyCouple(); return useQuery({ queryKey: pair ? qk.gameTally(pair.couple.id) : ['game-tally'], queryFn: () => gameTally(), enabled: !!pair }); }
export function useLadderToday() { const { data: pair } = useMyCouple(); return useQuery({ queryKey: pair ? qk.ladderToday(pair.couple.id) : ['ladder-today'], queryFn: ladderToday, enabled: !!pair }); }
export function useForfeitCards() { return useQuery({ queryKey: ['forfeit-cards'], queryFn: fetchForfeitCards, staleTime: 60 * 60_000 }); }
export function useGamePrompts(kind: 'hunt'|'twenty') { return useQuery({ queryKey: ['game-prompts', kind], queryFn: () => fetchGamePrompts(kind), staleTime: 60 * 60_000 }); }
export function useGameStories(enabled = true) { const { data: pair } = useMyCouple(); return useQuery({ queryKey: pair ? ['game-stories', pair.couple.id] : ['game-stories'], queryFn: () => getStories(), enabled: !!pair && enabled }); }
export function useTwentySecret(id: string, enabled: boolean) { return useQuery({ queryKey: ['twenty-secret', id], queryFn: () => twentySecret(id), enabled: !!id && enabled, retry: false }); }

function useRefresh() { const { data: pair } = useMyCouple(); const qc = useQueryClient(); return (gameId?: string) => { const id = pair?.couple.id; if (!id) return; [qk.games(id), qk.gameTally(id), qk.ladderToday(id), ...(gameId ? [qk.game(id, gameId), qk.gameMoves(id, gameId)] : [])].forEach((queryKey) => { void qc.invalidateQueries({ queryKey }); }); }; }
export function useGameActions() {
  const refresh = useRefresh();
  const intent = useInputIntentId();
  const { data: pair } = useMyCouple();
  const qc = useQueryClient();
  // A finished game under the kept id means the lost start was already played out.
  const landed = (id: string) => !!pair && !!qc.getQueryData<GameRow[]>(qk.games(pair.couple.id))?.some((g) => g.id === id && g.status !== 'open');
  const start = useMutation({ mutationFn: ({ kind, clientId, args }: { kind: GameKind; clientId?: string; args: Record<string, unknown> }) => startGame(kind, args, clientId ?? intent.take([kind, args], landed)), onSuccess: (g: Record<string, unknown>) => { intent.reset(); refresh(typeof g.id === 'string' ? g.id : undefined); } });
  const move = useMutation({ mutationFn: ({ id, kind, payload }: { id: string; kind: string; payload: Record<string, unknown> }) => gameMove(id, kind, payload), onSuccess: (_, v) => refresh(v.id) });
  const cancel = useMutation({ mutationFn: cancelGame, onSuccess: (_, id) => refresh(id) });
  const ladder = useMutation({ mutationFn: ladderSubmit, onSuccess: () => refresh() });
  const forfeit = useMutation({ mutationFn: ({ id, card, custom }: { id: string; card: string | null; custom: string | null }) => pickForfeit(id, card, custom), onSuccess: (_, v) => refresh(v.id) });
  const keep = useMutation({ mutationFn: keepHuntPhoto, onSuccess: (_, id) => refresh(id) });
  const checkWord = useMutation({ mutationFn: ladderCheckWord });
  return { start: (kind: GameKind, clientId?: string, args: Record<string, unknown> = {}) => start.mutateAsync({ kind, clientId, args }), move: (id: string, kind: string, payload: Record<string, unknown>) => move.mutateAsync({ id, kind, payload }), cancel: (id: string) => cancel.mutateAsync(id), ladder: (steps: string[]) => ladder.mutateAsync(steps), forfeit: (id: string, card: string | null, custom: string | null) => forfeit.mutateAsync({ id, card, custom }), keepHuntPhoto: (id: string) => keep.mutateAsync(id), checkLadderWord: (word: string) => checkWord.mutateAsync(word), busy: start.isPending || move.isPending || cancel.isPending || ladder.isPending || forfeit.isPending || keep.isPending || checkWord.isPending };
}

export function useMyGameId() { const { session } = useAuth(); return session?.user.id ?? null; }

const prefListeners = new Set<() => void>();
const hideTallyCache = new Map<string, boolean>();
const prefSubscribe = (fn: () => void) => { prefListeners.add(fn); return () => { prefListeners.delete(fn); }; };
const getHideTally = (uid: string | undefined) => uid ? hideTallyCache.get(uid) ?? kv.getBool(`hide-game-tally:${uid}`) ?? false : false;
export function setHideGameTally(value: boolean, uid?: string) {
  if (uid) hideTallyCache.set(uid, value);
  try { if (uid) kv.set(`hide-game-tally:${uid}`, value); } catch { /* local cache is best effort */ }
  prefListeners.forEach((fn) => fn());
  savePrefs({ hide_game_tally: value });
}
export function useHideGameTally() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const q = useQuery({ queryKey: ['game-tally-pref', uid], enabled: !!uid, queryFn: async () => {
    const { data, error } = await supabase.from('user_prefs').select('prefs').eq('user_id', uid!).maybeSingle();
    if (error) throw error;
    return (data?.prefs as Record<string, unknown> | null)?.hide_game_tally === true;
  } });
  useEffect(() => { if (q.data !== undefined && uid) { hideTallyCache.set(uid, q.data); try { kv.set(`hide-game-tally:${uid}`, q.data); } catch { /* best effort */ } prefListeners.forEach((fn) => fn()); } }, [q.data, uid]);
  return useSyncExternalStore(prefSubscribe, () => getHideTally(uid), () => getHideTally(uid));
}
export function useSetHideGameTally() {
  const { session } = useAuth(); const uid = session?.user.id; const qc = useQueryClient();
  return async (value: boolean) => { if (uid) await qc.cancelQueries({ queryKey: ['game-tally-pref', uid], exact: true }); setHideGameTally(value, uid); if (uid) qc.setQueryData(['game-tally-pref', uid], value); };
}
