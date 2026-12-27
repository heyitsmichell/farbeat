// Watching, answering, keeping and saving little videos (migration 0054). The files stay private: links last an hour.
import { useCallback, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Directory, File, Paths } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { saveToGallery } from '../../modules/video-clip';
import { useAuth, useMyCouple } from './AppProvider';
import { sensitive } from './useSensitive';
import { useT } from '../i18n';
import { errorCode, friendlyError } from './errors';
import { newId } from './data';
import { supabase } from './supabase';
import { qk } from '../sync/realtime';
import { videoMime, type VideoRow } from './videoLogic';

async function call(fn: string, args: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.rpc(fn, args);
  if (error) throw error;
}
export const markWatched = (id: string) => call('mark_video_watched', { p_id: id });
export const heartVideo = (id: string, on: boolean) => call('answer_video', { p_id: id, p_heart: on, p_note: null });
export const answerVideo = (id: string, note: string) => call('answer_video', { p_id: id, p_heart: null, p_note: note.trim() });
export const deleteForBoth = (id: string) => call('delete_video', { p_id: id, p_unwatched_only: false });
export const removeForMe = (id: string) => call('remove_video_for_me', { p_id: id });

export async function videoUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('videos').createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}

/** Copies the video into the phone's own gallery. Only iPhone and Android 9 or older ask. */
export async function saveToPhone(v: Pick<VideoRow, 'storage_path'>, own = false): Promise<void> {
  if (Platform.OS === 'ios') {
    const p = await requestPermissionsAsync(true);
    if (!p.granted) throw new Error('PHOTOS_OFF');
  } else if (Number(Platform.Version) < 29) {
    const p = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE);
    if (p !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('PHOTOS_OFF');
  }
  const dir = new Directory(Paths.cache, 'video-save');
  if (!dir.exists) dir.create({ intermediates: true });
  const file = new File(dir, `farbeat-${newId()}.${/\.mov$/i.test(v.storage_path) ? 'mov' : 'mp4'}`);
  try {
    await File.downloadFileAsync(await videoUrl(v.storage_path), file);
    // A covered video does not leave the app before "Show it".
    if (!own && sensitive.policy() !== 'off' && !(await sensitive.passes(v.storage_path, file.uri, 'video'))) throw new Error('COVERED');
    if (Platform.OS === 'ios') await Asset.create(file.uri); else await saveToGallery(file.uri, file.name, videoMime(v.storage_path));
  } finally {
    try { if (file.exists) file.delete(); } catch { /* the phone empties its cache itself */ }
  }
}

export function useRefreshVideos(): () => void {
  const { data: pair } = useMyCouple();
  const qc = useQueryClient();
  const cid = pair?.couple.id;
  return useCallback(() => {
    if (!cid) return;
    void qc.invalidateQueries({ queryKey: qk.videos(cid) });
    void qc.invalidateQueries({ queryKey: qk.videoState(cid) });
  }, [cid, qc]);
}

export type VideoNews = { id: string; text: string; bad: boolean; settings?: boolean };
/** Keep in Memories and Save to phone, the same on the player and on the Videos page. */
export function useKeepAndSave() {
  const t = useT();
  const refresh = useRefreshVideos();
  const myId = useAuth().session?.user.id;
  const [busy, setBusy] = useState<'keep' | 'save' | null>(null);
  const [news, setNews] = useState<VideoNews | null>(null);
  const [limit, setLimit] = useState<VideoRow | null>(null);
  const keep = async (v: VideoRow) => {
    if (busy) return;
    setBusy('keep'); setNews(null);
    try {
      await call('keep_video', { p_id: v.id });
      setNews({ id: v.id, text: t('video.play.keptNow'), bad: false });
      refresh();
    } catch (e) {
      if (errorCode(e) === 'KEEP_LIMIT') setLimit(v); else setNews({ id: v.id, text: friendlyError(e), bad: true });
    } finally { setBusy(null); }
  };
  const save = async (v: VideoRow) => {
    if (busy) return;
    setBusy('save'); setNews(null);
    try {
      await saveToPhone(v, v.sender_id === myId);
      setNews({ id: v.id, text: t('video.play.saved'), bad: false });
    } catch (e) {
      const off = (e as Error)?.message === 'PHOTOS_OFF';
      if ((e as Error)?.message === 'COVERED') { setNews({ id: v.id, text: t('sensitive.openFirst'), bad: true }); return; }
      setNews({ id: v.id, text: t(off ? 'video.play.photosOff' : 'video.play.saveFailed'), bad: true, settings: off });
    } finally { setBusy(null); }
  };
  return { busy, news, setNews, limit, setLimit, keep, save };
}
