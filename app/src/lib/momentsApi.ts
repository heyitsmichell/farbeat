// Read-only queries for the "While you slept" digest and the monthly recap. RLS scopes everything to my couple.
import { supabase } from './supabase';
import { inWindow, localDay, summarizeDigest, type AwaySummary, type Digest } from './digest';
import { vibeLabels, type Vibe } from '../theme/tokens';
import type { RecapRows } from './recap';
import { yearRange } from './yearInSongs';
import { waitingVideos, type VideoRow } from './videoLogic';
import type { SongRow } from './songs';

const ROW_CAP = 2000;
/** Their little videos from this time that I have not watched. 0 when videos are off or can't be read: never a reason to lose the note. */
async function newVideos(startMs: number, endMs = Infinity): Promise<number> {
  try {
    const [{ data }, { data: auth }] = await Promise.all([supabase.rpc('get_videos'), supabase.auth.getSession()]);
    return waitingVideos((data ?? []) as VideoRow[], auth.session?.user.id).filter((v) => { const at = Date.parse(v.created_at); return at >= startMs && at <= endMs; }).length;
  } catch { return 0; }
}
function rows<T>(r: { data: unknown; error: unknown }): T[] {
  if (r.error) throw r.error;
  return (r.data ?? []) as T[];
}

/** What my partner did between startMs and endMs (my sleep window). Null when nothing. */
export async function fetchWhileYouSlept(a: { coupleId: string; myId: string; partnerId: string; partnerName: string; startMs: number; endMs: number }): Promise<Digest | null> {
  const from = new Date(a.startMs).toISOString(); const to = new Date(a.endMs).toISOString();
  const win = { startMs: a.startMs, endMs: a.endMs };
  const [taps, beats, tucks, vibes, letters, videos] = await Promise.all([
    supabase.from('taps').select('created_at, kind').eq('couple_id', a.coupleId).eq('sender_id', a.partnerId).gte('created_at', from).lte('created_at', to).limit(500),
    supabase.from('heartbeats').select('created_at').eq('couple_id', a.coupleId).eq('sender_id', a.partnerId).gte('created_at', from).lte('created_at', to).limit(200),
    supabase.from('tuck_ins').select('created_at').eq('couple_id', a.coupleId).eq('sender_id', a.partnerId).eq('recipient_id', a.myId).gte('created_at', from).lte('created_at', to).limit(5),
    supabase.from('vibe_checkins').select('vibe, note, created_at').eq('couple_id', a.coupleId).eq('user_id', a.partnerId).gte('created_at', from).lte('created_at', to).order('created_at', { ascending: false }).limit(1),
    supabase.from('letters').select('created_at').eq('couple_id', a.coupleId).eq('author_id', a.partnerId).eq('recipient_id', a.myId).gte('created_at', from).lte('created_at', to).limit(20),
    newVideos(a.startMs, a.endMs),
  ]);
  const t = rows<{ created_at: string; kind: string | null }>(taps);
  const v = rows<{ vibe: Vibe; note: string | null }>(vibes)[0];
  return summarizeDigest(a.partnerName, {
    hearts: t.filter((r) => r.kind !== 'hug' && inWindow(r.created_at, win)).length,
    hugs: t.filter((r) => r.kind === 'hug' && inWindow(r.created_at, win)).length,
    heartbeats: rows(beats).length,
    letters: rows(letters).length,
    videos,
    tuckedIn: rows(tucks).length > 0,
    vibe: v ? { label: vibeLabels[v.vibe] ?? '', note: v.note } : null,
  });
}

export async function fetchAnchorTimezone(coupleId: string): Promise<string> {
  const { data } = await supabase.from('couples').select('anchor_timezone').eq('id', coupleId).maybeSingle();
  return (data as { anchor_timezone?: string } | null)?.anchor_timezone || 'UTC';
}

/** Everything the recap needs for [startMs, endMs); summarizeMonth does the exact trimming. */
export async function fetchMonthRows(coupleId: string, startMs: number, endMs: number): Promise<RecapRows> {
  const from = new Date(startMs).toISOString(); const to = new Date(endMs).toISOString();
  const day0 = localDay(startMs - 86_400_000, 'UTC'); const day1 = localDay(endMs + 86_400_000, 'UTC');
  const q = (table: string, cols: string) => supabase.from(table).select(cols).eq('couple_id', coupleId).gte('created_at', from).lt('created_at', to).limit(ROW_CAP);
  const [taps, beats, holds, letters, vibes, tucks, answers, prompts, songs] = await Promise.all([
    q('taps', 'sender_id, created_at, kind'),
    q('heartbeats', 'sender_id, created_at'),
    q('hand_holds', 'created_at'),
    q('letters', 'created_at'),
    q('vibe_checkins', 'created_at'),
    q('tuck_ins', 'created_at'),
    q('prompt_responses', 'couple_prompt_id, user_id, body, created_at'),
    supabase.from('couple_prompts').select('id, prompt_date').eq('couple_id', coupleId).gte('prompt_date', day0).lte('prompt_date', day1).limit(100),
    q('songs', 'sender_id, created_at, title, artist, art_url, loved_at'),
  ]);
  const songRows = rows<{ sender_id: string; created_at: string; title: string; artist: string | null; art_url: string | null; loved_at: string | null }>(songs)
    .map(({ art_url, ...r }) => ({ ...r, artwork_url: art_url }));
  return {
    songs: songRows,
    taps: rows(taps), heartbeats: rows(beats), handHolds: rows(holds), letters: rows(letters),
    answers: rows(answers), prompts: rows(prompts), other: [...rows<{ created_at: string }>(vibes), ...rows<{ created_at: string }>(tucks)],
  };
}

/** What my partner sent since `sinceMs` (the server caps this at 7 days). */
export async function fetchAwaySummary(sinceMs: number): Promise<AwaySummary> {
  const [{ data, error }, videos] = await Promise.all([supabase.rpc('get_away_summary', { p_since: new Date(sinceMs).toISOString() }), newVideos(sinceMs)]);
  if (error) throw error;
  const r = ((data as Record<string, unknown>[] | null) ?? [])[0] ?? {};
  const n = (k: string) => Number(r[k] ?? 0);
  return { hearts: n('hearts'), hugs: n('hugs'), heartbeats: n('heartbeats'), touches: n('touches'), doodles: n('doodles'), voices: n('voices'), letters: n('letters'), videos, answeredPrompt: r.answered_prompt === true };
}

export type OurDates = { togetherSince: string | null; myBirth: { month: number; day: number } | null; partnerBirth: { month: number; day: number } | null };
const birth = (r?: { birth_month: number | null; birth_day: number | null } | null) => (r && r.birth_month != null && r.birth_day != null ? { month: r.birth_month, day: r.birth_day } : null);

export async function fetchOurDates(coupleId: string, myId: string, partnerId: string | undefined): Promise<OurDates> {
  const [c, p] = await Promise.all([
    supabase.from('couples').select('together_since').eq('id', coupleId).maybeSingle(),
    supabase.from('profiles').select('id, birth_month, birth_day').in('id', partnerId ? [myId, partnerId] : [myId]),
  ]);
  if (c.error) throw c.error;
  if (p.error) throw p.error;
  const list = (p.data ?? []) as { id: string; birth_month: number | null; birth_day: number | null }[];
  return { togetherSince: (c.data as { together_since?: string | null } | null)?.together_since ?? null, myBirth: birth(list.find((x) => x.id === myId)), partnerBirth: birth(list.find((x) => x.id === partnerId)) };
}

export async function setTogetherSince(date: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_together_since', { p_date: date });
  if (error) throw error;
}
export async function setMyBirthday(month: number | null, day: number | null): Promise<void> {
  const { error } = await supabase.rpc('set_my_birthday', { p_month: month, p_day: day });
  if (error) throw error;
}

/** Songs of one local calendar year for the couple, oldest first (summarizeYear does the exact trimming). */
export async function fetchYearSongs(coupleId: string, year: number, tz: string): Promise<SongRow[]> {
  const { startMs, endMs } = yearRange(year, tz);
  const { data, error } = await supabase.from('songs')
    .select('id, sender_id, recipient_id, provider, url, title, artist, art_url, note, opened_at, later_at, loved_at, created_at')
    .eq('couple_id', coupleId).gte('created_at', new Date(startMs).toISOString()).lt('created_at', new Date(endMs).toISOString())
    .order('created_at', { ascending: true }).limit(ROW_CAP);
  if (error) throw error;
  return (data ?? []) as SongRow[];
}
