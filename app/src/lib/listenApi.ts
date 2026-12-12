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
