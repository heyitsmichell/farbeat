// Phase 1 (Pro) API + hooks: Our soundtrack, Study room, Draw together. Server: migration 0030.
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth, useMyCouple } from './AppProvider';
import { qk } from '../sync/realtime';
import { useIntentId, useTick } from './togetherHooks';
import { useProStatus } from './pro';
import type { SongProvider, SongRow } from './songs';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

const useIds = () => {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  return { userId: session?.user.id, coupleId: pair?.couple.id as string | undefined };
};
const KEY_OFF = ['phase1-off'] as const;

// ---- Our soundtrack
const SONG_COLS = 'id, sender_id, recipient_id, provider, url, title, artist, art_url, note, opened_at, later_at, loved_at, created_at';
export async function fetchSongs(): Promise<SongRow[]> {
  const { data, error } = await supabase.from('songs').select(SONG_COLS).order('created_at', { ascending: false }).limit(300);
  if (error) throw error;
  return (data ?? []) as SongRow[];
}
export type SongInput = { provider: SongProvider; url: string; title: string; artist: string | null; artUrl: string | null; note: string | null };

export function useSongs() {
  const { coupleId } = useIds();
  const q = useQuery({ queryKey: coupleId ? qk.songs(coupleId) : KEY_OFF, queryFn: fetchSongs, enabled: !!coupleId });
  return { songs: q.data ?? [], isLoading: q.isLoading, isError: q.isError, refetch: q.refetch };
}

export function useSongActions() {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  const refresh = () => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.songs(coupleId) }); };
  const intent = useIntentId();
  const send = useMutation({
    mutationFn: (v: SongInput) => rpc<string>('send_song', { p_client_id: intent.take(), p_provider: v.provider, p_url: v.url, p_title: v.title, p_artist: v.artist, p_art_url: v.artUrl, p_note: v.note }),
    onSuccess: () => { intent.reset(); refresh(); },
  });
  const mark = useMutation({ mutationFn: (v: { id: string; action: 'opened' | 'later' | 'loved' | 'unloved' }) => rpc<void>('mark_song', { p_id: v.id, p_action: v.action }), onSuccess: refresh });
  return { send: (v: SongInput) => send.mutateAsync(v), mark: (id: string, action: 'opened' | 'later' | 'loved' | 'unloved') => mark.mutateAsync({ id, action }), busy: send.isPending };
}

// ---- Study room
export type FocusRow = { id: string; user_id: string; task: string | null; minutes: number; started_at: string; ends_at: string; ended_at: string | null; joined_id: string | null };
export const FOCUS_FREE_MINUTES = 25;
export const FOCUS_LENGTHS = [25, 50, 90] as const;

export async function fetchFocus(): Promise<FocusRow[]> {
  const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { data, error } = await supabase.from('focus_sessions').select('id, user_id, task, minutes, started_at, ends_at, ended_at, joined_id')
    .gte('started_at', since).order('started_at', { ascending: false }).limit(60);
  if (error) throw error;
  return (data ?? []) as FocusRow[];
}

/** A session still running at `now`. */
export const isRunning = (f: FocusRow | null | undefined, now: number) => !!f && !f.ended_at && Date.parse(f.ends_at) > now;

/** `tickMs`: how often the running/left state refreshes (1 s on the timer, slower on the hub). */
export function useFocus(tickMs = 1000) {
  const { coupleId, userId } = useIds();
  const q = useQuery({ queryKey: coupleId ? qk.focus(coupleId) : KEY_OFF, queryFn: fetchFocus, enabled: !!coupleId });
  const now = useTick(tickMs);
  const rows = q.data ?? [];
  const mine = useMemo(() => rows.find((f) => f.user_id === userId && isRunning(f, now)) ?? null, [rows, userId, now]);
  const theirs = useMemo(() => rows.find((f) => f.user_id !== userId && isRunning(f, now)) ?? null, [rows, userId, now]);
  return { mine, theirs, now, isLoading: q.isLoading, refetch: q.refetch };
}

export function useFocusActions() {
  const { coupleId } = useIds();
  const qc = useQueryClient();
  const refresh = () => { if (coupleId) { void qc.invalidateQueries({ queryKey: qk.focus(coupleId) }); void qc.invalidateQueries({ queryKey: qk.focusWeek(coupleId) }); } };
  const intent = useIntentId();
  const start = useMutation({
    mutationFn: (v: { minutes: number; task: string | null; notify: boolean; join?: string | null }) =>
      rpc<string>('start_focus', { p_client_id: intent.take(), p_minutes: v.minutes, p_task: v.task, p_notify: v.notify, p_join: v.join ?? null }),
    onSuccess: () => { intent.reset(); refresh(); },
  });
  const end = useMutation({ mutationFn: (id: string) => rpc<void>('end_focus', { p_id: id }), onSuccess: refresh });
  return {
    start: (minutes: number, task: string | null, notify: boolean) => start.mutateAsync({ minutes, task, notify }),
    join: (sessionId: string, task: string | null) => start.mutateAsync({ minutes: FOCUS_FREE_MINUTES, task, notify: false, join: sessionId }),
    end: (id: string) => end.mutateAsync(id),
    busy: start.isPending || end.isPending,
  };
}

/** Minutes focused at the same time this week (Pro only; null for free couples, so no PRO_REQUIRED call is made). */
export function useFocusWeek() {
  const { coupleId } = useIds();
  const pro = useProStatus().pro;
  const q = useQuery({ queryKey: coupleId ? qk.focusWeek(coupleId) : KEY_OFF, queryFn: () => rpc<number>('focus_week_together'), enabled: !!coupleId && pro });
  return pro ? (q.data ?? null) : null;
}

/** "6 h 20 min" / "45 min". */
export function formatMinutes(m: number): string {
  const h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
}
/** "18:24" for a countdown. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// ---- Draw together
export const startLiveDraw = (notify: boolean) => rpc<string>('start_live_draw', { p_notify: notify });
