// Private Broadcast channel `couple:{id}` (ADR-008, CONTRACTS.md). Invalidates TanStack Query keys.
import type { QueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { attachPresence, detachPresence, onChannelJoined } from './presence';
import { applyReaction, parseReaction, type ReactionMap } from '../lib/phase2';
import { createCatchUp } from './catchUp';

export const qk = {
  couple: (id: string) => ['couple', id] as const,
  vibes: (id: string) => ['vibes', id] as const,
  prompt: (id: string) => ['prompt', id] as const,
  matches: (id: string) => ['matches', id] as const,
  taps: (id: string) => ['taps', id] as const,
  heartbeat: (id: string) => ['heartbeat', id] as const,
  tuckIn: (id: string) => ['tuck-in', id] as const,
  letters: (id: string) => ['letters', id] as const,
  weather: (id: string) => ['weather', id] as const,
  // Phase 2
  lastFelt: (id: string) => ['last-felt', id] as const,
  reactions: (id: string, couplePromptId?: string) => (couplePromptId ? ['reactions', id, couplePromptId] : ['reactions', id]) as readonly string[],
  togetherDays: (id: string) => ['together-days', id] as const,
  // Phase 4b
  touchPatterns: (id: string) => ['touch-patterns', id] as const,
  cargo: (id: string) => ['cargo', id] as const,
  touches: (id: string) => ['touches', id] as const,
  gameRounds: (id: string) => ['game-rounds', id] as const,
  // v2 Together
  voices: (id: string) => ['voices', id] as const,
  callProposals: (id: string) => ['call-proposals', id] as const,
  watchItems: (id: string) => ['watch-items', id] as const,
  ritual: (id: string) => ['ritual', id] as const,
  myMission: (id: string) => ['my-mission', id] as const,
  partnerMission: (id: string) => ['partner-mission', id] as const,
  likes: (id: string) => ['likes', id] as const,
  wishes: (id: string, ownerId?: string) => (ownerId ? ['wishes', id, ownerId] : ['wishes', id]) as readonly string[],
  sleepSessions: (id: string) => ['sleep-sessions', id] as const,
  doodle: (id: string) => ['doodle', id] as const,
  proStatus: (id: string) => ['pro-status', id] as const,
  // Phase 1 (Pro): Our soundtrack, Study room
  songs: (id: string) => ['songs', id] as const,
  focus: (id: string) => ['focus', id] as const,
  focusWeek: (id: string) => ['focus-week', id] as const,
  games: (id: string) => ['games', id] as const,
  game: (id: string, gameId: string) => ['game', id, gameId] as const,
  gameMoves: (id: string, gameId: string) => ['game-moves', id, gameId] as const,
  gameTally: (id: string) => ['game-tally', id] as const,
  ladderToday: (id: string) => ['ladder-today', id] as const,
  // Phase 3a: visit planner (fund is read from part 2 on)
  visit: (id: string) => ['visit', id] as const,
  fund: (id: string) => ['fund', id] as const,
  // Phase 3b: date nights (library, one date, sessions)
  dates: (id: string) => ['dates', id] as const,
  videos: (id: string) => ['videos', id] as const,
  videoState: (id: string) => ['video-state', id] as const,
  // Phase 3d: Our world
  map: (id: string) => ['map', id] as const,
  mapState: (id: string) => ['map-state', id] as const,
} as const;

export type BroadcastEvent =
  | 'vibe' | 'prompt_answered' | 'date_match' | 'entitlement_changed' | 'couple_updated'
  // v1.1 delight layer
  | 'tap' | 'heartbeat' | 'tuck_in' | 'letter_sent' | 'letter_opened' | 'weather_updated'
  // Phase 2
  | 'felt' | 'hug' | 'answer_reaction'
  // Phase 4b
  | 'touch' | 'cargo_earned' | 'game_round' | 'game_guess'
  // v2 Together
  | 'voice_ready' | 'voice_played' | 'call_proposal' | 'watch_countdown' | 'watch_item' | 'ritual' | 'mission_done' | 'doodle'
  // Farbeat Pro
  | 'pro_changed'
  // Phase 1
  | 'song' | 'focus'
  | 'game_started' | 'game_move' | 'game_done'
  // 2b Listen together
  | 'listen_queue' | 'listen_ended'
  // Phase 3a
  | 'visit_updated' | 'fund_updated'
  // Phase 3b
  | 'dates_updated'
  // Phase 3c
  | 'video'
  // Phase 3d
  | 'map'
  // Your Mochi colour (0072)
  | 'profile_changed';
export const EVENTS: BroadcastEvent[] = [
  'vibe', 'prompt_answered', 'date_match', 'entitlement_changed', 'couple_updated',
  'tap', 'heartbeat', 'tuck_in', 'letter_sent', 'letter_opened', 'weather_updated',
  'felt', 'hug', 'answer_reaction',
  'touch', 'cargo_earned', 'game_round', 'game_guess',
  'voice_ready', 'voice_played', 'call_proposal', 'watch_countdown', 'watch_item', 'ritual', 'mission_done', 'doodle',
  'pro_changed',
  'song', 'focus', 'game_started', 'game_move', 'game_done',
  'listen_queue', 'listen_ended',
  'visit_updated', 'fund_updated',
  'dates_updated',
  'video',
  'map',
  'profile_changed',
];
/** Events that count as an interaction (refresh "days together"). */
export const INTERACTION_EVENTS: BroadcastEvent[] = ['vibe', 'prompt_answered', 'tap', 'heartbeat', 'tuck_in', 'letter_sent', 'hug', 'answer_reaction', 'touch', 'game_round', 'game_guess', 'voice_ready', 'call_proposal', 'watch_item', 'ritual', 'doodle', 'song', 'game_started', 'game_move', 'game_done'];

type Listener = (e: BroadcastEvent, payload: unknown) => void;
const listeners = new Set<Listener>();
/** Observe every couple broadcast (used by Phase 2 hooks). Returns unsubscribe. */
export function onCoupleEvent(fn: Listener): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** Which query keys each broadcast event invalidates. Pure, unit-testable. */
export function keysFor(event: BroadcastEvent, coupleId: string, payload?: unknown): (readonly unknown[])[] {
  switch (event) {
    case 'vibe': return [qk.vibes(coupleId)];
    case 'prompt_answered': return [qk.prompt(coupleId), ['responses']];
    case 'date_match': return [qk.matches(coupleId)];
    case 'entitlement_changed':
    case 'couple_updated': return [qk.couple(coupleId), ['my-couple']];
    case 'tap': return [qk.taps(coupleId)];
    case 'heartbeat': return [qk.heartbeat(coupleId)];
    case 'tuck_in': return [qk.tuckIn(coupleId), qk.vibes(coupleId)];
    case 'letter_sent':
    case 'letter_opened': return [qk.letters(coupleId)];
    case 'weather_updated': return [qk.weather(coupleId)];
    case 'felt': return [qk.lastFelt(coupleId), qk.taps(coupleId), qk.heartbeat(coupleId)];
    case 'hug': return [qk.taps(coupleId)];
    case 'answer_reaction': return [qk.reactions(coupleId)];
    case 'touch': return [qk.touches(coupleId)];
    case 'cargo_earned': return [qk.cargo(coupleId)];
    case 'game_round':
    case 'game_guess': return [qk.gameRounds(coupleId)];
    case 'game_started':
    case 'game_move':
    case 'game_done': {
      const p = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
      const id = typeof p.game_id === 'string' ? p.game_id : typeof p.id === 'string' ? p.id : null;
      return [qk.games(coupleId), qk.gameTally(coupleId), qk.ladderToday(coupleId), ...(id ? [qk.game(coupleId, id), qk.gameMoves(coupleId, id)] : [])];
    }
    case 'voice_ready':
    case 'voice_played': return [qk.voices(coupleId)];
    case 'call_proposal': return [qk.callProposals(coupleId)];
    case 'watch_countdown':
    case 'watch_item': return [qk.watchItems(coupleId)];
    case 'ritual': return [qk.ritual(coupleId), qk.cargo(coupleId)];
    case 'mission_done': return [qk.partnerMission(coupleId)];
    case 'doodle': return [qk.doodle(coupleId)];
    case 'pro_changed': return [qk.proStatus(coupleId), qk.couple(coupleId), ['my-couple'], qk.dates(coupleId), qk.mapState(coupleId)];
    case 'song': return [qk.songs(coupleId)];
    case 'focus': return [qk.focus(coupleId), qk.focusWeek(coupleId)];
    // The queue prefix invalidates every couple-scoped queue query.
    case 'listen_queue':
    case 'listen_ended': return [['listen-queue']];
    // the visit RPCs also move couples.next_visit_at, so refresh the couple the same way couple_updated does
    case 'visit_updated': return [qk.visit(coupleId), qk.fund(coupleId), ['my-couple'], qk.map(coupleId)];
    case 'fund_updated': return [qk.fund(coupleId)];
    case 'dates_updated': return [qk.dates(coupleId)];
    case 'video': return [qk.videos(coupleId), qk.videoState(coupleId)];
    case 'map': return [qk.map(coupleId), ['map-photos']];
    // set_mochi_colour: the couple query carries the partner's profile, my-profile mine.
    case 'profile_changed': return [qk.couple(coupleId), ['my-couple'], ['my-profile']];
  }
}

/** Everything the channel keeps fresh: what may be out of date after the channel was down. */
export function liveKeys(coupleId: string): (readonly unknown[])[] {
  const keys = [...EVENTS.flatMap((ev) => keysFor(ev, coupleId)), qk.togetherDays(coupleId), ['game', coupleId], ['game-moves', coupleId]];
  return [...new Map(keys.map((k) => [JSON.stringify(k), k])).values()];
}

export function subscribeCouple(coupleId: string, qc: QueryClient, onEvent?: (e: BroadcastEvent, payload: unknown) => void, userId?: string) {
  // Private channels require an authenticated realtime token.
  supabase.realtime.setAuth().catch(() => {});
  const channel = supabase.channel(`couple:${coupleId}`, { config: { private: true, presence: { key: userId ?? '' } } });
  if (userId) attachPresence(channel as unknown as Parameters<typeof attachPresence>[0], userId);
  for (const ev of EVENTS) {
    channel.on('broadcast', { event: ev }, (msg) => {
      for (const key of keysFor(ev, coupleId, msg.payload)) qc.invalidateQueries({ queryKey: key });
      if (INTERACTION_EVENTS.includes(ev)) qc.invalidateQueries({ queryKey: qk.togetherDays(coupleId) });
      if (ev === 'answer_reaction') {
        const r = parseReaction(msg.payload);
        if (r) qc.setQueryData<ReactionMap>(qk.reactions(coupleId, r.couplePromptId), (m) => (m ? applyReaction(m, r.answerId, r.reactorId, r.reaction) : m));
      }
      listeners.forEach((l) => { try { l(ev, msg.payload); } catch { /* listener errors never break the channel */ } });
      onEvent?.(ev, msg.payload);
    });
  }
  const catchUp = createCatchUp(qc, liveKeys(coupleId));
  channel.subscribe((status: string) => {
    if (status === 'SUBSCRIBED') { onChannelJoined(); catchUp.joined(); } else catchUp.lost();
  });
  return () => { catchUp.stop(); detachPresence(); supabase.removeChannel(channel); };
}
