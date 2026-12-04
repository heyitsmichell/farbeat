// Song queries shared by the screens and the widget sync. No React or AppProvider imports, so useWidgetSync
// (which runs inside AppProvider) and the headless widget task can use it without an import cycle.
import { supabase } from './supabase';
import { songForWidget, type SongRow } from './songs';

const SONG_COLS = 'id, sender_id, recipient_id, provider, url, title, artist, art_url, note, opened_at, later_at, loved_at, created_at';

/** Songs of one couple, newest first. Scoped by couple: RLS also lets you read an archived couple for 30 days (ADR-023). */
export async function fetchSongs(coupleId: string): Promise<SongRow[]> {
  const { data, error } = await supabase.from('songs').select(SONG_COLS).eq('couple_id', coupleId)
    .order('created_at', { ascending: false }).limit(300);
  if (error) throw error;
  return (data ?? []) as SongRow[];
}

/** Headless widget refresh: the song the widget should show for the signed-in user. undefined = could not tell (leave the widget alone). */
export async function songForWidgetNow(): Promise<SongRow | null | undefined> {
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  if (!uid) return undefined;
  const { data: m, error } = await supabase.from('couple_members').select('couple_id').eq('user_id', uid).is('left_at', null).limit(1);
  if (error) return undefined;
  const cid = (m as { couple_id: string }[] | null)?.[0]?.couple_id;
  if (!cid) return null;
  return songForWidget(await fetchSongs(cid), uid);
}
