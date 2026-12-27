// The little videos outbox on this phone: files, upload and server calls behind videoOutbox.ts.
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { Directory, File, Paths, UploadType } from 'expo-file-system';
import { useAuth, useMyCouple } from './AppProvider';
import { newId } from './data';
import { errorCode } from './errors';
import { storage } from './mmkv';
import { supabase, supabaseAnonKey, supabaseUrl } from './supabase';
import { qk } from '../sync/realtime';
import { classifySendError, clampVideoMs, videoMime, videoPath, type VideoRow, type VideoState } from './videoLogic';
import { createVideoOutbox, type OutboxView, type VideoDraft, type VideoOutbox } from './videoOutbox';

const folder = (userId: string) => new Directory(Paths.document, 'videos', userId);
export const draftUri = (userId: string, d: VideoDraft): string => new File(folder(userId), d.file).uri;

let net: NetInfoState | null = null;
NetInfo.addEventListener((s) => { net = s; });
const sentListeners = new Set<() => void>();

async function upload(userId: string, d: VideoDraft, onProgress: (f: number) => void, signal: AbortSignal): Promise<void> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id !== userId) throw new Error('UNAUTHENTICATED');
  const file = new File(folder(userId), d.file);
  const r = await file.createUploadTask(`${supabaseUrl}/storage/v1/object/videos/${videoPath(d.coupleId, userId, d.id, d.file)}`, {
    httpMethod: 'POST',
    uploadType: UploadType.BINARY_CONTENT,
    headers: { authorization: `Bearer ${data.session.access_token}`, apikey: supabaseAnonKey, 'content-type': videoMime(d.file), 'cache-control': 'max-age=3600' },
    onProgress: (p) => { if (p.totalBytes > 0) onProgress(p.bytesSent / p.totalBytes); },
    signal,
  }).uploadAsync();
  // "Duplicate" = an earlier try got through and only its answer was lost.
  if ((r.status >= 200 && r.status < 300) || /duplicate|already exists/i.test(r.body ?? '')) return;
  if (r.status >= 500 || r.status === 408 || r.status === 429) throw new Error(`connection ${r.status}`);
  // The refusal does not say why, so ask.
  const state = await supabase.rpc('get_video_state');
  throw new Error((state.data as VideoState | null)?.paused ? 'VIDEO_PAUSED' : `upload ${r.status}`);
}

const boxes = new Map<string, VideoOutbox>();
export function videoOutbox(userId: string): VideoOutbox {
  const had = boxes.get(userId);
  if (had) return had;
  const key = `videos.outbox.${userId}`;
  const box = createVideoOutbox({
    load: () => storage.getString(key),
    save: (j) => storage.set(key, j),
    upload: (d, p, s) => upload(userId, d, p, s),
    send: async (d) => {
      const { error } = await supabase.rpc('send_video', {
        p_client_id: d.id, p_path: videoPath(d.coupleId, userId, d.id, d.file), p_duration_ms: clampVideoMs(d.ms), p_note: d.note || null, p_reply_to: d.replyTo, p_can_save: d.canSave,
      });
      if (error) throw error;
    },
    removeFile: (d) => { try { new File(folder(userId), d.file).delete(); } catch { /* already gone */ } },
    online: () => onlineManager.isOnline(),
    onWifi: () => net?.type === 'wifi' || net?.type === 'ethernet',
    classify: (e) => classifySendError(e, onlineManager.isOnline()),
    onSent: () => sentListeners.forEach((l) => l()),
    fileGone: (e) => errorCode(e) === 'INVALID_PATH',
  });
  boxes.set(userId, box);
  return box;
}

/** Account deletion (R2-C-08): unsent clips and notes must not outlive the account. A plain sign-out keeps them. */
export function forgetVideos(userId: string) {
  // The account is already gone: each step runs by itself and none may block the sign-out.
  try { videoOutbox(userId).clear(); } catch { console.warn('forgetVideos: could not clear the outbox'); }
  try {
    const dir = folder(userId);
    if (dir.exists) dir.delete();
  } catch { console.warn('forgetVideos: could not delete the folder'); }
  boxes.delete(userId);
  try { storage.remove(`videos.outbox.${userId}`); } catch { console.warn('forgetVideos: could not remove the list'); }
}

/** Moves a new recording out of the cache, which the phone may empty, and remembers it. */
export function saveRecording(userId: string, a: { uri: string; coupleId: string; ms: number; replyTo: string | null }): VideoDraft {
  const id = newId();
  const file = `${id}.${/\.mov$/i.test(a.uri) ? 'mov' : 'mp4'}`;
  const dir = folder(userId);
  if (!dir.exists) dir.create({ intermediates: true });
  void new File(a.uri).move(new File(dir, file));
  const d = { id, coupleId: a.coupleId, file, ms: a.ms, note: '', canSave: storage.getBoolean('videos.canSave') ?? true, replyTo: a.replyTo, at: new Date().toISOString() };
  videoOutbox(userId).add(d, 'kept');
  return { ...d, state: 'kept' };
}
export const rememberCanSave = (v: boolean) => storage.set('videos.canSave', v);
export const freeBytes = (): number => { try { return Paths.availableDiskSpace; } catch { return Infinity; } };

const NONE: OutboxView = { drafts: [], progress: {} };
/** This phone's unsent videos for the current couple. */
export function useOutbox(): { box: VideoOutbox | null; drafts: VideoDraft[]; progress: Record<string, number> } {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const box = session ? videoOutbox(session.user.id) : null;
  const view = useSyncExternalStore(box?.subscribe ?? (() => () => {}), box?.getView ?? (() => NONE));
  return { box, drafts: view.drafts.filter((d) => d.coupleId === pair?.couple.id), progress: view.progress };
}

export function useVideoState() {
  const { data: pair } = useMyCouple();
  const cid = pair?.couple.id;
  return useQuery({
    queryKey: qk.videoState(cid ?? 'off'), enabled: !!cid,
    queryFn: async (): Promise<VideoState> => { const { data, error } = await supabase.rpc('get_video_state'); if (error) throw error; return data as VideoState; },
  });
}
export function useVideos(enabled = true) {
  const { data: pair } = useMyCouple();
  const cid = pair?.couple.id;
  return useQuery({
    queryKey: qk.videos(cid ?? 'off'), enabled: !!cid && enabled,
    queryFn: async (): Promise<VideoRow[]> => { const { data, error } = await supabase.rpc('get_videos'); if (error) throw error; return (data ?? []) as VideoRow[]; },
  });
}
export async function takeBackVideo(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_video', { p_id: id, p_unwatched_only: true });
  if (error) throw error;
}

/** Mounted once while someone is signed in: carries on when the app opens, comes back, or finds a connection. */
export function useVideoOutboxSync(): void {
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const qc = useQueryClient();
  const userId = session?.user.id;
  const cid = pair?.couple.id;
  useEffect(() => {
    if (!userId || !cid) return;
    const box = videoOutbox(userId);
    const go = () => { void box.run(); };
    go();
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') go(); });
    const offNet = NetInfo.addEventListener(() => setTimeout(go, 300)); // after onlineManager has heard the same news
    const sent = () => { void qc.invalidateQueries({ queryKey: qk.videos(cid) }); void qc.invalidateQueries({ queryKey: qk.videoState(cid) }); };
    sentListeners.add(sent);
    return () => { app.remove(); offNet(); sentListeners.delete(sent); };
  }, [userId, cid, qc]);
}
