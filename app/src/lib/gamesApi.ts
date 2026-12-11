import { supabase } from './supabase';
import { uuidv7 } from '../sync/uuidv7';
import type { GameMove, GameRow, GameTally, LadderToday, GameKind } from './games';

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

export const startGame = (kind: GameKind, args: Record<string, unknown> = {}, clientId = uuidv7()) =>
  rpc<Record<string, unknown>>('start_game', { p_client_id: clientId, p_kind: kind, p_args: args });
export const startGameWithId = (id: string, kind: GameKind, args: Record<string, unknown> = {}) =>
  rpc<Record<string, unknown>>('start_game', { p_client_id: id, p_kind: kind, p_args: args });
export const gameMove = (id: string, kind: string, payload: Record<string, unknown>) => rpc<Record<string, unknown>>('game_move', { p_game_id: id, p_kind: kind, p_payload: payload });
export const cancelGame = (id: string) => rpc<void>('cancel_game', { p_game_id: id });
export const getGames = (limit = 30) => rpc<GameRow[]>('get_games', { p_limit: limit });
export const gameTally = (month: string | null = null) => rpc<GameTally>('game_tally', { p_month: month });
export const ladderToday = () => rpc<LadderToday>('ladder_today');
export const ladderSubmit = (steps: string[]) => rpc<Record<string, unknown>>('ladder_submit', { p_steps: steps });
export const pickForfeit = (id: string, card: string | null, custom: string | null) => rpc<Record<string, unknown>>('pick_forfeit', { p_game_id: id, p_card: card, p_custom: custom });
export const keepHuntPhoto = (id: string) => rpc<string>('keep_hunt_photo', { p_game_id: id });
export const getStories = (limit = 50) => rpc<{ id: string; created_at: string; finished_at: string; lines: number; first_line: string }[]>('get_stories', { p_limit: limit });
export const twentySecret = (id: string) => rpc<string>('twenty_secret', { p_game_id: id });
export const ladderCheckWord = (word: string) => rpc<boolean>('ladder_check_word', { p_word: word });
export async function fetchGamePrompts(kind: 'hunt'|'twenty'): Promise<{ id: string; body: string; sort: number }[]> {
  const { data, error } = await supabase.from('game_prompts').select('id,body,sort').eq('kind', kind).eq('lang', 'en').order('sort');
  if (error) throw error;
  return (data ?? []) as { id: string; body: string; sort: number }[];
}

export async function fetchGame(id: string): Promise<GameRow | null> {
  const { data, error } = await supabase.from('games').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as GameRow | null;
}
export async function fetchGameMoves(id: string): Promise<GameMove[]> {
  const { data, error } = await supabase.from('game_moves').select('id,game_id,user_id,kind,payload,created_at').eq('game_id', id).order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as GameMove[];
}
export async function fetchForfeitCards(): Promise<{ id: string; title: string; body: string; route: string; sort: number }[]> {
  const { data, error } = await supabase.from('forfeit_cards').select('id,title,body,route,sort').order('sort').order('id');
  if (error) throw error;
  return (data ?? []) as { id: string; title: string; body: string; route: string; sort: number }[];
}
