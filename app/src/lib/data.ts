// Thin typed data layer over PostgREST/RPC. RLS is the security boundary (ADR-002); never trust the client.
import { DATE_NIGHTS_LIVE } from './dates';
import { supabase } from './supabase';
import { requireSession } from './requireSession';
import type { Vibe } from '../theme/tokens';
import { uuidv7 } from '../sync/uuidv7';
import { getOutbox } from '../sync/outboxClient';
import { promptResponseId } from './promptId';

export type Couple = {
  id: string; status: 'pending' | 'active' | 'archived';
  invite_code: string | null; invite_expires_at: string | null;
  next_visit_at: string | null; reunion_title: string | null;
  is_premium: boolean; subscribed_by_user_id: string | null; subscription_expires_at: string | null;
  countdown_started_at?: string | null; origin_city?: string | null; destination_city?: string | null;
};
export type Profile = { id: string; display_name: string | null; timezone: string; sleep_start: string | null; sleep_end: string | null; weather_lat?: number | null; weather_lon?: number | null; share_felt_receipts?: boolean; share_presence?: boolean; mochi_colour?: string | null; mochi_wear?: string | null };
export type VibeRow = { id: string; couple_id: string; user_id: string; vibe: Vibe; note: string | null; created_at: string };

export async function fetchMyCouple(userId: string): Promise<{ couple: Couple; partner: Profile | null } | null> {
  // Any query error throws so react-query retries; null only means "membership query succeeded, no row" (C-01).
  await requireSession();
  const { data: mem, error: memErr } = await supabase.from('couple_members').select('couple_id').eq('user_id', userId).is('left_at', null).maybeSingle();
  if (memErr) throw memErr;
  if (!mem) return null;
  const { data: couple, error: coupleErr } = await supabase.from('couples').select('*').eq('id', mem.couple_id).single();
  if (coupleErr) throw coupleErr;
  if (!couple) throw new Error('couple row missing');
  const { data: others, error: othersErr } = await supabase.from('couple_members').select('user_id').eq('couple_id', mem.couple_id).neq('user_id', userId).is('left_at', null);
  if (othersErr) throw othersErr;
  let partner: Profile | null = null;
  if (others?.[0]) {
    const { data, error: pErr } = await supabase.from('profiles').select('id, display_name, timezone, sleep_start, sleep_end, weather_lat, weather_lon, share_felt_receipts, share_presence, mochi_colour, mochi_wear').eq('id', others[0].user_id).maybeSingle();
    if (pErr) throw pErr;
    partner = data as Profile | null;
  }
  return { couple: couple as Couple, partner };
}

export async function fetchLatestVibes(coupleId: string): Promise<VibeRow[]> {
  const { data, error } = await supabase.from('latest_vibes').select('*').eq('couple_id', coupleId);
  if (error) throw error;
  return (data ?? []) as VibeRow[];
}

/** Offline-safe: goes through the outbox with a client uuid v7 (ADR-007). */
export async function sendVibe(coupleId: string, userId: string, vibe: Vibe, note?: string) {
  const ob = await getOutbox();
  await ob.enqueue('insert', { table: 'vibe_checkins', entity: 'vibe', couple_id: coupleId, user_id: userId, vibe, note: note ?? null });
  void ob.flush();
}

export async function ensureTodayPrompt() {
  const { data, error } = await supabase.rpc('ensure_today_prompt');
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as { couple_prompt_id: string; prompt_date: string; prompt_id: string; body: string };
}

export async function fetchResponses(couplePromptId: string) {
  // RLS returns the partner's row only after I have answered (ADR-006).
  const { data, error } = await supabase.from('prompt_responses').select('id, user_id, body').eq('couple_prompt_id', couplePromptId);
  if (error) throw error;
  return data as { id: string; user_id: string; body: string }[];
}

export async function submitAnswer(couplePromptId: string, coupleId: string, userId: string, body: string) {
  const ob = await getOutbox();
  // Deterministic id per (prompt, user): a second tap or a retry hits INSERT OR IGNORE, and the server dedupes on the same id.
  await ob.enqueue('insert', { table: 'prompt_responses', entity: `prompt:${couplePromptId}`, couple_prompt_id: couplePromptId, couple_id: coupleId, user_id: userId, body }, promptResponseId(couplePromptId, userId));
  return ob.flush();
}

export async function createInvite() {
  const { data, error } = await supabase.rpc('create_invite');
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as { couple_id: string; invite_code: string; invite_expires_at: string };
}
/** Who a code belongs to, without joining. Throws INVITE_NOT_FOUND / INVITE_EXPIRED / SELF_INVITE / ALREADY_PAIRED / RATE_LIMITED. */
export async function peekInvite(code: string): Promise<{ inviterName: string | null; expiresAt: string }> {
  const { data, error } = await supabase.rpc('peek_invite', { p_code: code });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as { inviter_name: string | null; expires_at: string } | null | undefined;
  if (!row) throw Object.assign(new Error('INVITE_NOT_FOUND'), { code: 'INVITE_NOT_FOUND' });
  if (new Date(row.expires_at).getTime() < Date.now()) throw Object.assign(new Error('INVITE_EXPIRED'), { code: 'INVITE_EXPIRED' });
  return { inviterName: row.inviter_name?.trim() || null, expiresAt: row.expires_at };
}
export async function joinByCode(code: string) {
  const { data, error } = await supabase.rpc('join_couple_by_code', { p_code: code });
  if (error) throw error;
  // NULL = invalid or expired code (DB returns NULL instead of raising so the failed
  // attempt row survives for rate limiting — see CONTRACTS.md "DB implementation notes").
  if (data == null) throw Object.assign(new Error('INVITE_NOT_FOUND'), { code: 'INVITE_NOT_FOUND' });
  return data as string;
}

/** Stable order (created_at, id) so the deck does not reshuffle; cards this user already swiped are left out when userId is given. */
export async function fetchDateCards(userId?: string) {
  const { data, error } = await supabase.from('date_cards').select('id, title, description, mode, budget, energy').order('created_at', { ascending: true }).order('id', { ascending: true }).limit(500);
  if (error) throw error;
  let seen = new Set<string>();
  if (userId) {
    const sw = await supabase.from('date_swipes').select('card_id').eq('user_id', userId).limit(2000);
    if (sw.error) throw sw.error;
    seen = new Set((sw.data ?? []).map((r: { card_id: string }) => r.card_id));
  }
  return pickUnswiped(data as DateCardRow[], seen, 50);
}
export type DateCardRow = { id: string; title: string; description: string | null; mode: string; budget: number; energy: string };
export const pickUnswiped = (cards: DateCardRow[], seen: Set<string>, max: number) => cards.filter((c) => !seen.has(c.id)).slice(0, max);
export async function fetchMatches(coupleId: string) {
  const read = (cols: string) => supabase.from('date_matches').select(`card_id, date_cards(${cols})`).eq('couple_id', coupleId);
  // date_cards.kit_id comes with date nights (migration 0049). Without the column (42703) the matches still load.
  let res = await read(DATE_NIGHTS_LIVE ? 'title, description, kit_id' : 'title, description');
  if (res.error?.code === '42703') res = await read('title, description');
  if (res.error) throw res.error;
  return res.data as unknown as { card_id: string; date_cards: { title: string; description: string | null; kit_id?: string | null } | null }[];
}
export async function swipe(coupleId: string, userId: string, cardId: string, liked: boolean) {
  const ob = await getOutbox();
  await ob.enqueue('upsert', {
    table: 'date_swipes', onConflict: 'couple_id,user_id,card_id', entity: `swipe:${cardId}`,
    couple_id: coupleId, user_id: userId, card_id: cardId, liked, swiped_at: new Date().toISOString(),
  });
  void ob.flush();
}

export async function fetchMemories(coupleId: string) {
  const { data, error } = await supabase.from('memories').select('id, kind, caption, milestone_date, created_at').eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  return data as { id: string; kind: string; caption: string | null; milestone_date: string | null; created_at: string }[];
}

export const newId = uuidv7;

/** Offline-safe RPC through the outbox; the outbox row id doubles as the client idempotency id (ADR-007). */
export async function queueRpc(fn: string, argsFor: (clientId: string) => Record<string, unknown>, entity: string): Promise<string> {
  const ob = await getOutbox();
  const id = newId();
  await ob.enqueue('rpc', { fn, args: argsFor(id), entity }, id);
  void ob.flush();
  return id;
}
export const queueTap = () => queueRpc('send_tap', (id) => ({ p_client_id: id }), 'tap');
export const queueTuckIn = () => queueRpc('tuck_in', (id) => ({ p_client_id: id }), 'tuck_in');
export const queueHeartbeat = (pattern: unknown) => queueRpc('send_heartbeat', (id) => ({ p_client_id: id, p_pattern: pattern }), 'heartbeat');
