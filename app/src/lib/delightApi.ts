// Typed data layer for the v1.1 delight features (CONTRACTS.md "v1.1 Delight layer additions"). RLS is the boundary.
import { supabase } from './supabase';
import type { HeartbeatEvent } from './delight/heartbeat';
import type { SkyCondition } from './delight/sky';
import { newId } from './data';

export type TapRow = { id: string; sender_id: string; created_at: string; kind?: 'heart' | 'hug'; felt_at?: string | null };
export type HeartbeatRow = { id: string; sender_id: string; pattern: HeartbeatEvent[]; created_at: string; played_at: string | null; felt_at?: string | null };
export type LetterRow = {
  id: string; couple_id: string; author_id: string; recipient_id: string; title: string;
  unlock_type: 'date' | 'feeling' | 'reunion' | 'after_visit'; unlock_at: string | null; opened_at: string | null; created_at: string;
};

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

/** Returns today_count in the sender's local day. client_id makes retries idempotent. */
export const sendTap = (clientId: string = newId()) => rpc<number>('send_tap', { p_client_id: clientId });
export const sendHeartbeat = (pattern: HeartbeatEvent[], clientId: string = newId()) =>
  rpc<string>('send_heartbeat', { p_client_id: clientId, p_pattern: pattern });
export const tuckIn = (clientId: string = newId()) => rpc<void>('tuck_in', { p_client_id: clientId });
export const openLetter = (letterId: string) => rpc<void>('open_letter', { p_letter_id: letterId });
export const markTogether = () => rpc<void>('mark_together');
export const mintWidgetToken = (deviceId: string) => rpc<string>('mint_widget_token', { p_device_id: deviceId });
/** With a device id only that phone's token is revoked; without one, all of the user's. */
export const revokeWidgetTokens = (deviceId?: string) => rpc<void>('revoke_widget_tokens', deviceId === undefined ? undefined : { p_device_id: deviceId });

/** Last ~36 h of the couple's taps; callers bucket per sender timezone. */
export async function fetchRecentTaps(coupleId: string): Promise<TapRow[]> {
  const since = new Date(Date.now() - 36 * 3_600_000).toISOString();
  const { data, error } = await supabase.from('taps').select('id, sender_id, created_at, kind, felt_at').eq('couple_id', coupleId).eq('kind', 'heart').gte('created_at', since).order('created_at', { ascending: false }).limit(500);
  if (error) throw error;
  return (data ?? []) as TapRow[];
}

export async function fetchLatestHeartbeat(coupleId: string, partnerId: string): Promise<HeartbeatRow | null> {
  const { data, error } = await supabase.from('heartbeats').select('id, sender_id, pattern, created_at, played_at, felt_at')
    .eq('couple_id', coupleId).eq('sender_id', partnerId).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return (data as HeartbeatRow | null) ?? null;
}

export async function markHeartbeatPlayed(id: string) {
  await supabase.from('heartbeats').update({ played_at: new Date().toISOString() }).eq('id', id).is('played_at', null);
}

export async function fetchPartnerWeather(partnerId: string): Promise<{ condition: SkyCondition; temp_c: number | null } | null> {
  const { data, error } = await supabase.from('user_weather').select('condition, temp_c').eq('user_id', partnerId).maybeSingle();
  if (error) throw error;
  return (data as { condition: SkyCondition; temp_c: number | null } | null) ?? null;
}

/** Whether I tucked my partner in during the current night (last 18 h). */
export async function fetchMyRecentTuckIn(coupleId: string, myId: string): Promise<boolean> {
  const since = new Date(Date.now() - 18 * 3_600_000).toISOString();
  const { data, error } = await supabase.from('tuck_ins').select('id').eq('couple_id', coupleId).eq('sender_id', myId).gte('created_at', since).limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

export async function fetchLetters(coupleId: string): Promise<LetterRow[]> {
  const { data, error } = await supabase.from('letters').select('id, couple_id, author_id, recipient_id, title, unlock_type, unlock_at, opened_at, created_at').eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []) as LetterRow[];
}

/** RLS returns nothing until the letter is unlocked (author can always read). */
export async function fetchLetterBody(letterId: string): Promise<{ body: string | null; media_path: string | null } | null> {
  const { data, error } = await supabase.from('letter_bodies').select('body, media_path').eq('letter_id', letterId).maybeSingle();
  if (error) throw error;
  return (data as { body: string | null; media_path: string | null } | null) ?? null;
}

export type NewLetter = {
  coupleId: string; authorId: string; recipientId: string; title: string; body: string;
  unlockType: 'date' | 'feeling' | 'reunion' | 'after_visit'; unlockAt?: Date | null;
  /** Given by a caller that may retry, so that it can look for the letter afterwards. */
  id?: string;
};
/** Pro-gated by RLS. Envelope first, then the separate body row (ADR-019). */
export async function createLetter(l: NewLetter): Promise<string> {
  const id = l.id ?? newId();
  const { error } = await supabase.from('letters').insert({
    id, couple_id: l.coupleId, author_id: l.authorId, recipient_id: l.recipientId, title: l.title,
    unlock_type: l.unlockType, unlock_at: l.unlockType === 'date' ? l.unlockAt?.toISOString() ?? null : null,
  });
  if (error) throw error;
  const { error: e2 } = await supabase.from('letter_bodies').insert({ letter_id: id, body: l.body });
  if (e2) { await supabase.from('letters').delete().eq('id', id); throw e2; }
  return id;
}

/** A letter I wrote, by id: null when it was never saved, `body: null` when only the envelope was. */
export async function findMyLetter(id: string): Promise<{ body: string | null } | null> {
  const { data, error } = await supabase.from('letters').select('id').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const found = await fetchLetterBody(id);
  return { body: found?.body ?? null };
}

export async function addLetterBody(letterId: string, body: string): Promise<void> {
  const { error } = await supabase.from('letter_bodies').insert({ letter_id: letterId, body });
  if (error) throw error;
}

/** Have I sealed a goodbye letter for this visit? The key sits under the letters key, so letter events refresh it. */
export function sealedGoodbyeQuery(coupleId: string, authorId: string, visitId: string) {
  return {
    queryKey: ['letters', coupleId, 'goodbye', authorId, visitId],
    enabled: !!coupleId && !!authorId && !!visitId,
    networkMode: 'always' as const,
    retry: 1,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.from('letters').select('id, letter_bodies(letter_id)')
        .eq('couple_id', coupleId).eq('author_id', authorId).eq('unlock_type', 'after_visit').eq('visit_id', visitId);
      if (error) throw error;
      // An envelope whose words never arrived is not a sealed letter.
      return (data ?? []).some((row) => [row.letter_bodies].flat().some(Boolean));
    },
  };
}

export async function insertHandHold(coupleId: string, userId: string, startedAt: Date, endedAt: Date) {
  const { error } = await supabase.from('hand_holds').insert({ couple_id: coupleId, user_id: userId, started_at: startedAt.toISOString(), ended_at: endedAt.toISOString() });
  if (error) throw error;
}
