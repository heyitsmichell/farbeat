// Phase 4b "Moments" data layer (non-React). RPCs only for writes; SELECT for catalog tables. See docs/CONTRACTS.md "Phase 4b".
import { supabase } from './supabase';
import { queueRpc } from './data';
import { isPatternColor, parsePulses, type CargoItem, type GameQuestion, type GameRound, type Pulse, type TouchPattern } from './moments4b';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export async function fetchTouchPatterns(coupleId: string): Promise<TouchPattern[]> {
  const { data, error } = await supabase.from('touch_patterns').select('id, name, color, pattern, created_by, created_at').eq('couple_id', coupleId).order('created_at', { ascending: true });
  if (error) throw error;
  return ((data ?? []) as { id: string; name: string; color: string; pattern: unknown; created_by?: string | null }[])
    .map((r) => ({ id: r.id, name: r.name, color: isPatternColor(r.color) ? r.color : 'blush', pattern: parsePulses(r.pattern), created_by: r.created_by }));
}
/** Upsert by client-generated id (idempotent). */
export const saveTouchPattern = (id: string, name: string, color: string, pattern: Pulse[]) =>
  rpc<string>('save_touch_pattern', { p_id: id, p_name: name.trim(), p_color: color, p_pattern: pattern });
export const deleteTouchPattern = (id: string) => rpc<void>('delete_touch_pattern', { p_id: id });
/** Offline-safe through the outbox; the outbox id is the client id. patternId null = built-in heart. */
export const sendTouch = (patternId: string | null): Promise<string> =>
  queueRpc('send_touch', (id) => ({ p_client_id: id, p_pattern_id: patternId }), 'touch');

export const fetchCargo = () => rpc<CargoItem[]>('get_cargo');

export const fetchGameRounds = (limit = 30) => rpc<GameRound[]>('get_game_rounds', { p_limit: limit });
export async function fetchGameQuestions(): Promise<GameQuestion[]> {
  const { data, error } = await supabase.from('game_questions').select('id, body, options');
  if (error) throw error;
  return (data ?? []) as GameQuestion[];
}
type StartArgs = { clientId: string; choice: number } & ({ questionId: string } | { custom: string; options: string[] });
export const startGuessRound = (a: StartArgs) => rpc<string>('start_guess_round', {
  p_client_id: a.clientId, p_choice: a.choice,
  p_question_id: 'questionId' in a ? a.questionId : null,
  p_custom: 'custom' in a ? a.custom : null,
  p_options: 'options' in a ? a.options : null,
});
export const submitGuess = (roundId: string, choice: number) => rpc<{ correct: boolean; asker_choice: number }>('submit_guess', { p_round_id: roundId, p_choice: choice });
export const cancelGuessRound = (roundId: string) => rpc<void>('cancel_guess_round', { p_round_id: roundId });
