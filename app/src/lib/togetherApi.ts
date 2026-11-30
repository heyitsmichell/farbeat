// v2 "Together" data layer (non-React): typed wrappers for every RPC/table in docs/CONTRACTS.md 'v2 "Together"'.
// Direct RPCs take a client id (idempotent replays); `queue*` variants go through the offline outbox.
import { supabase } from './supabase';
import { queueRpc } from './data';
import type {
  CallProposal, Doodle, LikesProfile, Mission, MorningVoice, PartnerMission, RitualKind, RitualSession, SleepSession, WatchItem, WatchStatus, WishItem,
} from './together';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function rows<T>(table: string, cols: string, build: (q: any) => any): Promise<T[]> {
  const { data, error } = await build(supabase.from(table).select(cols));
  if (error) throw error;
  return (data ?? []) as T[];
}
const one = <T>(d: T[] | T | null): T | null => (Array.isArray(d) ? (d[0] ?? null) : d);

// ---- voice (storage upload is the voice screen's job; bucket `voices`, path {couple}/{me}/{uuid}.m4a)
export const queueMorningVoice = (path: string, durationMs: number): Promise<string> =>
  queueRpc('queue_morning_voice', (id) => ({ p_client_id: id, p_path: path, p_duration_ms: durationMs }), 'voice');
export const sendMorningVoice = (clientId: string, path: string, durationMs: number) => rpc<string>('queue_morning_voice', { p_client_id: clientId, p_path: path, p_duration_ms: durationMs });
export const markVoicePlayed = (id: string) => rpc<void>('mark_voice_played', { p_id: id });
/** Voices I may see: ones to me once delivered, ones I sent. Newest first. */
export const fetchVoices = (limit = 10) => rows<MorningVoice>('morning_voices', 'id, sender_id, recipient_id, storage_path, duration_ms, deliver_after, released_at, superseded_at, played_at, created_at', (q) => q.is('superseded_at', null).order('created_at', { ascending: false }).limit(limit));
/** Short-lived URL to play a voice file (recipient only after delivery). */
export async function voiceUrl(path: string, seconds = 300): Promise<string> {
  const { data, error } = await supabase.storage.from('voices').createSignedUrl(path, seconds);
  if (error || !data) throw error ?? new Error('VOICE_NOT_FOUND');
  return data.signedUrl;
}

// ---- call proposals
export const proposeCall = (clientId: string, at: Date, note: string | null) => rpc<string>('propose_call', { p_client_id: clientId, p_at: at.toISOString(), p_note: note });
export const respondCall = (id: string, status: 'accepted' | 'declined') => rpc<void>('respond_call', { p_id: id, p_status: status });
export const cancelCall = (id: string) => rpc<void>('cancel_call', { p_id: id });
export const fetchCallProposals = () => rows<CallProposal>('call_proposals', 'id, proposer_id, recipient_id, at, note, status, created_at, responded_at', (q) => q.in('status', ['pending', 'accepted']).order('at', { ascending: true }).limit(10));

// ---- watch
export const fetchWatchItems = () => rows<WatchItem>('watch_items', 'id, added_by, title, note, status, position, created_at, updated_at', (q) => q.order('position', { ascending: true }).order('created_at', { ascending: true }).limit(200));
export const addWatchItem = (clientId: string, title: string, note: string | null) => rpc<string>('add_watch_item', { p_client_id: clientId, p_title: title.trim(), p_note: note });
export const updateWatchItem = (id: string, patch: { status?: WatchStatus; note?: string; position?: number }) =>
  rpc<void>('update_watch_item', { p_id: id, p_status: patch.status ?? null, p_note: patch.note ?? null, p_position: patch.position ?? null });
export const removeWatchItem = (id: string) => rpc<void>('remove_watch_item', { p_id: id });
/** Resolves with starts_at plus my local send/receive times, for clock-offset math. */
export async function startWatchCountdown(itemId: string): Promise<{ startsAt: string; sentMs: number; recvMs: number }> {
  const sentMs = Date.now();
  const startsAt = await rpc<string>('start_watch_countdown', { p_item_id: itemId });
  return { startsAt, sentMs, recvMs: Date.now() };
}

// ---- rituals
export const startRitual = (clientId: string, kind: RitualKind) => rpc<string>('start_ritual', { p_client_id: clientId, p_kind: kind });
export const joinRitual = (id: string) => rpc<void>('join_ritual', { p_id: id });
export const endRitual = (id: string) => rpc<void>('end_ritual', { p_id: id });
/** Newest ritual session (open or just ended), or null. */
export async function fetchLatestRitual(): Promise<RitualSession | null> {
  const r = await rows<RitualSession>('ritual_sessions', 'id, kind, started_by, started_at, joined_by, joined_at, ended_at', (q) => q.order('started_at', { ascending: false }).limit(1));
  return r[0] ?? null;
}

// ---- missions (owner-only)
export const getMyMission = async () => one(await rpc<Mission[] | Mission | null>('get_my_mission'));
export const swapMission = async () => one(await rpc<Mission[] | Mission | null>('swap_mission'));
export const completeMission = () => rpc<void>('complete_mission');
export const getPartnerMissionStatus = async () => one(await rpc<PartnerMission[] | PartnerMission | null>('get_partner_mission_status'));

// ---- likes + wishlist
export const setLikesProfile = (sizes: Record<string, string>, alwaysYes: string, idealDate: string) =>
  rpc<void>('set_likes_profile', { p_sizes: sizes, p_always_yes: alwaysYes, p_ideal_date: idealDate });
export const fetchLikesProfiles = () => rows<LikesProfile>('likes_profile', 'user_id, sizes, always_yes, ideal_date, updated_at', (q) => q);
export const fetchWishItems = (ownerId: string) => rpc<WishItem[]>('get_wish_items', { p_owner: ownerId });
export async function addWish(id: string, ownerId: string, coupleId: string, text: string): Promise<void> {
  const { error } = await supabase.from('wish_items').insert({ id, owner_id: ownerId, couple_id: coupleId, text: text.trim() });
  if (error) throw error;
}
export async function updateWish(id: string, text: string): Promise<void> {
  const { error } = await supabase.from('wish_items').update({ text: text.trim() }).eq('id', id);
  if (error) throw error;
}
export async function deleteWish(id: string): Promise<void> {
  const { error } = await supabase.from('wish_items').delete().eq('id', id);
  if (error) throw error;
}
export const claimWish = (id: string) => rpc<void>('claim_wish', { p_id: id });
export const unclaimWish = (id: string) => rpc<void>('unclaim_wish', { p_id: id });

// ---- sleep together
export const queueSleepSession = (startedAt: Date, endedAt: Date, both: boolean): Promise<string> =>
  queueRpc('log_sleep_session', (id) => ({ p_client_id: id, p_started_at: startedAt.toISOString(), p_ended_at: endedAt.toISOString(), p_both: both }), 'sleep_session');
export const logSleepSession = (clientId: string, startedAt: Date, endedAt: Date, both: boolean) =>
  rpc<string>('log_sleep_session', { p_client_id: clientId, p_started_at: startedAt.toISOString(), p_ended_at: endedAt.toISOString(), p_both: both });
export const fetchSleepSessions = (limit = 30) => rows<SleepSession>('sleep_sessions', 'id, started_by, started_at, ended_at, both_present', (q) => q.order('started_at', { ascending: false }).limit(limit));

// ---- doodles (bucket `doodles`, path {couple}/{me}/{uuid}.{ext}; upload is the doodle screen's job)
export type DoodleInput = { kind: 'svg'; svg: unknown; caption?: string | null } | { kind: 'photo'; path: string; caption?: string | null };
const doodleArgs = (id: string, a: DoodleInput) => ({ p_client_id: id, p_kind: a.kind, p_svg: a.kind === 'svg' ? a.svg : null, p_path: a.kind === 'photo' ? a.path : null, p_caption: a.caption ?? null });
export const sendDoodle = (clientId: string, a: DoodleInput) => rpc<string>('send_doodle', doodleArgs(clientId, a));
export const queueDoodle = (a: DoodleInput): Promise<string> => queueRpc('send_doodle', (id) => doodleArgs(id, a), 'doodle');
export const latestDoodleForMe = async () => one(await rpc<Doodle[] | Doodle | null>('latest_doodle_for_me'));
export type SentDoodle = { id: string; sender_id: string; created_at: string };
// Scoped to the current couple: after an unpair the author can still read their old doodles (ADR-023), and an
// old one made a brand-new couple show "You drew one back" (R7-02).
export async function latestDoodleFromMe(userId: string, coupleId: string): Promise<SentDoodle | null> {
  const { data, error } = await supabase.from('doodles').select('id, sender_id, created_at').eq('sender_id', userId).eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(1);
  if (error) throw error;
  return one(data as SentDoodle[] | null);
}
/** True when my latest sent doodle is newer than the partner's latest doodle to me (or they have sent none). */
export function drewBackAfter(sentAt: string | null | undefined, receivedAt: string | null | undefined): boolean {
  if (!sentAt) return false;
  if (!receivedAt) return true;
  return new Date(sentAt).getTime() > new Date(receivedAt).getTime();
}
export async function doodleUrl(path: string, seconds = 300): Promise<string> {
  const { data, error } = await supabase.storage.from('doodles').createSignedUrl(path, seconds);
  if (error || !data) throw error ?? new Error('INVALID_PATH');
  return data.signedUrl;
}
