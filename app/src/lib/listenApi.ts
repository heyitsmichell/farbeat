import { supabase } from './supabase';
import type { ListenDate, ListenEnded, ListenHistorySession, ListenQueueItem, ListenRoomData, ListenSession, SoundtrackYouTube } from './listen';

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

export const listenClock = () => rpc<number>('listen_clock');
export const startListen = (notify = true) => rpc<ListenSession>('start_listen', { p_notify: notify });
export const endListen = (sessionId: string) => rpc<ListenEnded>('end_listen', { p_session_id: sessionId });
export async function queueAdd(args: { clientId: string; videoId: string; title: string; thumb: string | null; note: string | null }): Promise<string> {
  return rpc<string>('queue_add', { p_client_id: args.clientId, p_video_id: args.videoId, p_title: args.title, p_thumb: args.thumb, p_note: args.note });
}
export const queueRemove = (id: string) => rpc<void>('queue_remove', { p_id: id });
export const queueMove = (id: string, to: number) => rpc<void>('queue_move', { p_id: id, p_to: to });
export const passPick = () => rpc<string>('listen_pass_pick');
export const listenMark = (sessionId: string, queueId: string, outcome: ListenQueueOutcome) =>
  rpc<void>('listen_mark', { p_session_id: sessionId, p_queue_id: queueId, p_outcome: outcome });
// QA-P2-106: tell the server when music actually began (first synced start). Idempotent; best effort.
export const listenBegan = (sessionId: string) => rpc<string>('listen_began', { p_session_id: sessionId });
export type ListenQueueOutcome = 'played' | 'skipped' | 'blocked';
export const listenHeart = (sessionId: string, videoId: string, positionMs: number) =>
  rpc<void>('listen_heart', { p_session_id: sessionId, p_video_id: videoId, p_position_ms: Math.max(0, Math.min(86_400_000, Math.round(positionMs))) });
export const saveListen = (sessionId: string) => rpc<number>('save_listen_to_soundtrack', { p_session_id: sessionId });
export async function listenHistory(args: { limit?: number; before?: string | null; beforeId?: string | null } = {}): Promise<ListenHistorySession[]> {
  return rpc<ListenHistorySession[]>('listen_history', {
    p_limit: args.limit ?? 20,
    p_before: args.before ?? null,
    p_before_id: args.beforeId ?? null,
  });
}
export async function setListenDate(args: { weekday: number; localTime: string }): Promise<ListenDate> {
  return rpc<ListenDate>('set_listen_date', { p_weekday: args.weekday, p_local_time: args.localTime });
}
export const clearListenDate = () => rpc<void>('clear_listen_date');
export const sendJam = (url: string) => rpc<void>('listen_jam', { p_url: url.trim() });

export async function fetchSoundtrackYouTube(limit = 20): Promise<SoundtrackYouTube[]> {
  const { data, error } = await supabase.from('songs').select('id,url,title,artist,art_url,sender_id,created_at').eq('provider', 'youtube').order('created_at', { ascending: false }).limit(Math.max(1, Math.min(50, limit)));
  if (error) throw error;
  return (data ?? []) as SoundtrackYouTube[];
}

export async function fetchListenQueue(coupleId: string): Promise<ListenRoomData> {
  const [queueResult, roomResult] = await Promise.all([
    supabase.from('listen_queue').select('id,added_by,video_id,title,thumb,note,position,created_at').eq('couple_id', coupleId).order('position', { ascending: true }),
    supabase.from('listen_rooms').select('next_pick').eq('couple_id', coupleId).maybeSingle(),
  ]);
  if (queueResult.error) throw queueResult.error;
  if (roomResult.error) throw roomResult.error;
  return { items: (queueResult.data ?? []) as ListenQueueItem[], nextPick: roomResult.data?.next_pick ?? null };
}

export async function fetchListenDate(coupleId: string): Promise<ListenDate | null> {
  const { data, error } = await supabase.from('listen_dates').select('*').eq('couple_id', coupleId).maybeSingle();
  if (error) throw error;
  return data as ListenDate | null;
}

// QA-P2-109: realtime-js hands back the old channel for a topic that is still being removed, so re-entering
// the room must wait for every pending removal of that topic before it builds a new channel.
let sharedRoom: { coupleId: string; myId: string; channel: any; handlers: ListenRoomHandlers } | null = null;
const removingChannels = new Set<Promise<unknown>>();
export function removeListenChannel(channel: any): Promise<unknown> {
  if (sharedRoom && sharedRoom.channel === channel) sharedRoom = null;
  const done: Promise<unknown> = Promise.resolve(supabase.removeChannel(channel)).catch(() => null).then(() => { removingChannels.delete(done); });
  removingChannels.add(done);
  return done;
}
export async function freeListenChannel(coupleId: string): Promise<void> {
  const topic = `realtime:listen:${coupleId}`;
  await Promise.all([...removingChannels]);
  await Promise.all(supabase.getChannels().filter((channel) => channel.topic === topic).map((channel) => removeListenChannel(channel)));
  for (const channel of supabase.getChannels().filter((c) => c.topic === topic)) { try { (channel as any).teardown?.(); } catch { /* Best effort: a stuck channel must not block the room. */ } }
}

// QA-P2-109: one room channel per couple for the app session. Leaving the room untracks and mutes it
// instead of removing it, so there is never a leave/join race on the same topic (a late phx_leave, or
// realtime-js `_remove` filtering by topic, used to kill the freshly joined channel).
export type ListenRoomHandlers = {
  ctl?: (message: { payload: unknown }) => void; buffer_ready?: (message: { payload: unknown }) => void; heart?: (message: { payload: unknown }) => void;
  room_snapshot?: (message: { payload: unknown }) => void; snapshot_request?: (message: { payload: unknown }) => void; presence?: () => void; status?: (status: string) => void;
};
export async function acquireListenChannel(coupleId: string, myId: string): Promise<{ channel: any; handlers: ListenRoomHandlers; reused: boolean }> {
  if (sharedRoom && sharedRoom.coupleId === coupleId && sharedRoom.myId === myId && sharedRoom.channel.state === 'joined') {
    sharedRoom.handlers.ctl = undefined; sharedRoom.handlers.status = undefined; sharedRoom.handlers.presence = undefined; sharedRoom.handlers.snapshot_request = undefined;
    return { channel: sharedRoom.channel, handlers: sharedRoom.handlers, reused: true };
  }
  if (sharedRoom) await removeListenChannel(sharedRoom.channel);
  await freeListenChannel(coupleId);
  const handlers: ListenRoomHandlers = {};
  const channel: any = supabase.channel(`listen:${coupleId}`, { config: { private: true, broadcast: { ack: true }, presence: { key: myId } } });
  channel.on('broadcast', { event: 'ctl' }, (m: { payload: unknown }) => handlers.ctl?.(m));
  channel.on('broadcast', { event: 'buffer_ready' }, (m: { payload: unknown }) => handlers.buffer_ready?.(m));
  channel.on('broadcast', { event: 'heart' }, (m: { payload: unknown }) => handlers.heart?.(m));
  channel.on('broadcast', { event: 'room_snapshot' }, (m: { payload: unknown }) => handlers.room_snapshot?.(m));
  channel.on('broadcast', { event: 'snapshot_request' }, (m: { payload: unknown }) => handlers.snapshot_request?.(m));
  channel.on('presence', { event: 'sync' }, () => handlers.presence?.());
  sharedRoom = { coupleId, myId, channel, handlers };
  return { channel, handlers, reused: false };
}
export function releaseListenChannel(channel: any): void {
  if (!sharedRoom || sharedRoom.channel !== channel) return;
  sharedRoom.handlers.ctl = undefined; sharedRoom.handlers.buffer_ready = undefined; sharedRoom.handlers.heart = undefined; sharedRoom.handlers.room_snapshot = undefined; sharedRoom.handlers.presence = undefined; sharedRoom.handlers.status = undefined; sharedRoom.handlers.snapshot_request = undefined;
  try { void Promise.resolve(channel.untrack()).catch(() => {}); } catch { /* A dead channel is replaced on the next entry. */ }
}

// ADR-023: the reused room channel must not outlive the user's access (sign-out, unpair, archive).
export async function disposeListenChannel(): Promise<void> {
  const room = sharedRoom; sharedRoom = null;
  if (!room) return;
  room.handlers = {};
  try { await removeListenChannel(room.channel); } catch { /* Best effort. */ }
}
