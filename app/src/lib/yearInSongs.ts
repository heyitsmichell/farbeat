// "Your year in songs": pure summary of a calendar year of shared songs (no React, no network). Year-agnostic.
import { localDay } from './digest';
import { monthRange } from './recap';

export type YearSong = {
  sender_id: string; created_at: string; title: string; artist: string | null; art_url: string | null; loved_at?: string | null;
};

export type YearSummary<T extends YearSong = YearSong> = {
  year: number; total: number; mine: number; theirs: number; partnerName: string;
  topArtist: { name: string; count: number } | null;
  firstSong: T | null;
  /** month0 (0 to 11) with the most songs; ties go to the earlier month. Null when no songs. */
  busiestMonth: number | null;
  /** Songs in the busiest month (0 when none). */
  busiestMonthCount: number;
  /** Local day of the first song, e.g. '2 Jan' (Figma 114:483). */
  firstSongDay: string | null;
  loved: T[];
  longestStreakDays: number;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 'YYYY-MM-DD' -> '2 Jan'. */
export function shortDay(key: string): string {
  const [, m, d] = key.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

/** UTC instants of local midnight at the start of `year` and of `year + 1` in `tz`. */
export function yearRange(year: number, tz: string): { startMs: number; endMs: number } {
  return { startMs: monthRange(year, 0, tz).startMs, endMs: monthRange(year + 1, 0, tz).startMs };
}

/** The year to show: from 1 Dec Y through 15 Jan Y+1 (local), else null. */
export function yearInSongsWindow(now: Date, tz: string): number | null {
  const [y, m, d] = localDay(now.getTime(), tz).split('-').map(Number);
  if (m === 12) return y;
  if (m === 1 && d <= 15) return y - 1;
  return null;
}

export const isYearWorthShowing = (s: { total: number }): boolean => s.total >= 5;

const dayNum = (key: string): number => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000; };

export function summarizeYear<T extends YearSong>(all: T[], myId: string, partnerName: string, tz: string, year: number): YearSummary<T> {
  const { startMs, endMs } = yearRange(year, tz);
  const songs = all.filter((s) => { const t = Date.parse(s.created_at); return t >= startMs && t < endMs; })
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

  const artists = new Map<string, { name: string; count: number }>();
  for (const s of songs) {
    const name = s.artist?.trim();
    if (!name) continue;
    const k = name.toLowerCase();
    const e = artists.get(k) ?? { name, count: 0 };
    e.count += 1; artists.set(k, e); // Map keeps first-seen order, so ties resolve to the earliest.
  }
  let topArtist: { name: string; count: number } | null = null;
  for (const e of artists.values()) if (!topArtist || e.count > topArtist.count) topArtist = e;

  const perMonth = new Array<number>(12).fill(0);
  const days = new Set<number>();
  for (const s of songs) {
    const key = localDay(Date.parse(s.created_at), tz);
    perMonth[Number(key.split('-')[1]) - 1] += 1;
    days.add(dayNum(key));
  }
  let busiestMonth: number | null = null;
  perMonth.forEach((n, i) => { if (n > 0 && (busiestMonth === null || n > perMonth[busiestMonth])) busiestMonth = i; });

  let longest = 0; let run = 0; let prev = -Infinity;
  for (const d of [...days].sort((a, b) => a - b)) { run = d === prev + 1 ? run + 1 : 1; prev = d; if (run > longest) longest = run; }

  const mine = songs.filter((s) => s.sender_id === myId).length;
  return {
    year, total: songs.length, mine, theirs: songs.length - mine, partnerName,
    topArtist, firstSong: songs[0] ?? null, busiestMonth,
    busiestMonthCount: busiestMonth === null ? 0 : perMonth[busiestMonth],
    firstSongDay: songs[0] ? shortDay(localDay(Date.parse(songs[0].created_at), tz)) : null,
    loved: songs.filter((s) => s.loved_at).slice(0, 5),
    longestStreakDays: longest,
  };
}
