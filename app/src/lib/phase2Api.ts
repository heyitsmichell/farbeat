// Phase 2 "feel each other" data layer (non-React). RLS/RPC are the boundary; see docs/CONTRACTS.md "Phase 2".
import { supabase } from './supabase';
import { queueRpc } from './data';
import { setSharePresence } from '../sync/presence';
import { AckDedupe, buildReactionMap, pickLastFelt, type FeltKind, type LastFelt, type ReactionMap, type ReactionType } from './phase2';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

// ---- felt receipts
const acked = new AckDedupe();
export const resetAcks = () => acked.clear();

/** Call once a received tap/hug ('tap') or heartbeat is SHOWN. Deduped per session; never throws, never blocks UI. Resolves true if newly recorded. */
export async function ackFelt(kind: FeltKind, id: string): Promise<boolean> {
  if (!id || !acked.claim(kind, id)) return false;
  try {
    return await rpc<boolean>('ack_felt', { p_kind: kind, p_id: id });
  } catch (e) {
    // Transient failure: allow a retry on next show. Permanent ones (NOT_RECIPIENT etc.) stay claimed.
    const msg = (e as { message?: string } | null)?.message ?? '';
    if (!/NOT_RECIPIENT|INVALID_KIND|NOT_PAIRED/.test(msg)) acked.forget(kind, id);
    return false;
  }
}

/** My most recent sent tap/hug/heartbeat that the partner has felt. */
export async function fetchLastFelt(coupleId: string, myId: string): Promise<LastFelt | null> {
  const q = (table: 'taps' | 'heartbeats') =>
    supabase.from(table).select('id, felt_at').eq('couple_id', coupleId).eq('sender_id', myId).not('felt_at', 'is', null)
      .order('felt_at', { ascending: false }).limit(1).maybeSingle();
  const [t, h] = await Promise.all([q('taps'), q('heartbeats')]);
  if (t.error) throw t.error;
  if (h.error) throw h.error;
  const mk = (kind: FeltKind, r: { id: string; felt_at: string } | null): LastFelt | null => (r ? { kind, id: r.id, feltAt: r.felt_at } : null);
  return pickLastFelt(mk('tap', t.data as never), mk('heartbeat', h.data as never));
}

// ---- hugs (offline-safe through the outbox; outbox id doubles as client_id)
export const sendHug = (): Promise<string> => queueRpc('send_hug', (id) => ({ p_client_id: id }), 'hug');

// ---- prompt reactions
export const reactToAnswer = (answerId: string, reaction: ReactionType) => rpc<void>('react_to_answer', { p_answer_id: answerId, p_reaction: reaction });
export const clearAnswerReaction = (answerId: string) => rpc<void>('clear_answer_reaction', { p_answer_id: answerId });
export async function fetchAnswerReactions(couplePromptId: string): Promise<ReactionMap> {
  const { data, error } = await supabase.from('prompt_reactions').select('response_id, reactor_id, reaction').eq('couple_prompt_id', couplePromptId);
  if (error) throw error;
  return buildReactionMap((data ?? []) as { response_id: string; reactor_id: string; reaction: string }[]);
}

// ---- together days
export const fetchTogetherDays = () => rpc<number>('get_together_days');

// ---- sharing prefs (own profile row; column grant allows only these two)
export type SharingPrefs = { share_felt_receipts: boolean; share_presence: boolean };
export const DEFAULT_PREFS: SharingPrefs = { share_felt_receipts: true, share_presence: true };
export async function fetchMySharingPrefs(userId: string): Promise<SharingPrefs> {
  const { data, error } = await supabase.from('profiles').select('share_felt_receipts, share_presence').eq('id', userId).maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_PREFS, ...((data as Partial<SharingPrefs> | null) ?? {}) };
}
export async function updateSharingPrefs(patch: Partial<SharingPrefs>): Promise<void> {
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  if (!uid) throw new Error('UNAUTHENTICATED');
  const clean: Partial<SharingPrefs> = {};
  if (typeof patch.share_felt_receipts === 'boolean') clean.share_felt_receipts = patch.share_felt_receipts;
  if (typeof patch.share_presence === 'boolean') clean.share_presence = patch.share_presence;
  if (!Object.keys(clean).length) return;
  const { error } = await supabase.from('profiles').update(clean).eq('id', uid);
  if (error) throw error;
  if (clean.share_presence !== undefined) setSharePresence(clean.share_presence);
}
