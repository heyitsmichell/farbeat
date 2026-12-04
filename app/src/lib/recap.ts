// "Your month": pure aggregation of a month of shared rows (no React, no network).
import { localDay } from './digest';

export type RecapRows = {
  taps: { sender_id: string; created_at: string; kind?: string | null }[];
  heartbeats: { sender_id: string; created_at: string }[];
  handHolds: { created_at: string }[];
  letters: { created_at: string }[];
  answers: { couple_prompt_id: string; user_id: string; body: string; created_at: string }[];
  prompts: { id: string; prompt_date: string }[];
  /** Rows that count as "a day of us" but have no stat of their own (vibes, tuck-ins). */
  other: { created_at: string }[];
  /** Songs sent either way ("Our soundtrack"); loved_at marks the loved ones. */
  songs: { sender_id: string; created_at: string; title: string; artist: string | null; artwork_url: string | null; loved_at?: string | null }[];
};

export type SongOfMonth = { title: string; artist: string | null; artwork_url: string | null; sender_id: string; mine: boolean };

export type Recap = {
  heartsMine: number; heartsTheirs: number; hugs: number; hugsMine: number; hugsTheirs: number; heartbeats: number;
  promptsBoth: number; handHolds: number; letters: number; daysOfUs: number;
  /** Interactions counted for the "quiet month" rule. */
  total: number;
  quote: { mine: string; theirs: string } | null;
  songsMine: number; songsTheirs: number;
  /** The loved song if any, else the most recent. */
  songOfMonth: SongOfMonth | null;
};

const pad = (n: number) => String(n).padStart(2, '0');
export const monthKey = (y: number, m0: number) => `${y}-${pad(m0 + 1)}`;
export function parseMonthKey(k: string): { year: number; month0: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(k);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return { year: Number(m[1]), month0: Number(m[2]) - 1 };
}

function offsetMin(ms: number, tz: string): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second')) - ms) / 60_000);
}

/** UTC instants of local midnight at the start of month `m0` and of the next month, in `tz`. */
export function monthRange(year: number, m0: number, tz: string): { startMs: number; endMs: number } {
  const at = (y: number, m: number) => {
    const guess = Date.UTC(y, m, 1);
    const ms = guess - offsetMin(guess, tz) * 60_000;
    return guess - offsetMin(ms, tz) * 60_000;
  };
  return { startMs: at(year, m0), endMs: at(m0 === 11 ? year + 1 : year, (m0 + 1) % 12) };
}

/** Which month to show: the previous one during the first 3 days of a month, otherwise this one. */
export function recapMonth(now: Date, tz: string): { year: number; month0: number; isNew: boolean } {
  const [y, m, d] = localDay(now.getTime(), tz).split('-').map(Number);
  if (d <= 3) return m === 1 ? { year: y - 1, month0: 11, isNew: true } : { year: y, month0: m - 2, isNew: true };
  return { year: y, month0: m - 1, isNew: false };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m0: number): string => MONTHS[m0] ?? '';

export function summarizeMonth(rows: RecapRows, myId: string, tz: string, range: { startMs: number; endMs: number }): Recap {
  const inR = (iso: string) => { const t = Date.parse(iso); return t >= range.startMs && t < range.endMs; };
  const taps = rows.taps.filter((t) => inR(t.created_at));
  const hearts = taps.filter((t) => t.kind !== 'hug');
  const beats = rows.heartbeats.filter((t) => inR(t.created_at));
  const holds = rows.handHolds.filter((t) => inR(t.created_at));
  const letters = rows.letters.filter((t) => inR(t.created_at));
  const answers = rows.answers.filter((a) => inR(a.created_at));
  const other = rows.other.filter((o) => inR(o.created_at));
  const songs = (rows.songs ?? []).filter((x) => inR(x.created_at));
  const byNewest = [...songs].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const pick = byNewest.find((x) => x.loved_at) ?? byNewest[0];

  type Ans = (typeof answers)[number];
  const byPrompt = new Map<string, { mine?: Ans; theirs?: Ans }>();
  for (const a of answers) {
    const e = byPrompt.get(a.couple_prompt_id) ?? {};
    if (a.user_id === myId) e.mine = a; else e.theirs = a;
    byPrompt.set(a.couple_prompt_id, e);
  }
  const dateOf = new Map(rows.prompts.map((p) => [p.id, p.prompt_date]));
  const pairs = [...byPrompt.entries()].filter(([, e]) => e.mine && e.theirs)
    .sort((a, b) => (dateOf.get(a[0]) ?? '').localeCompare(dateOf.get(b[0]) ?? '') || a[1].mine!.created_at.localeCompare(b[1].mine!.created_at));
  const first = pairs[0]?.[1];

  const days = new Set<string>();
  for (const r of [...taps, ...beats, ...holds, ...letters, ...answers, ...other, ...songs]) days.add(localDay(Date.parse(r.created_at), tz));

  return {
    heartsMine: hearts.filter((t) => t.sender_id === myId).length,
    heartsTheirs: hearts.filter((t) => t.sender_id !== myId).length,
    hugs: taps.length - hearts.length,
    hugsMine: taps.filter((t) => t.kind === 'hug' && t.sender_id === myId).length,
    hugsTheirs: taps.filter((t) => t.kind === 'hug' && t.sender_id !== myId).length,
    heartbeats: beats.length, promptsBoth: pairs.length, handHolds: holds.length, letters: letters.length,
    daysOfUs: days.size,
    total: taps.length + beats.length + holds.length + letters.length + answers.length + songs.length,
    songsMine: songs.filter((x) => x.sender_id === myId).length,
    songsTheirs: songs.filter((x) => x.sender_id !== myId).length,
    songOfMonth: pick ? { title: pick.title, artist: pick.artist, artwork_url: pick.artwork_url, sender_id: pick.sender_id, mine: pick.sender_id === myId } : null,
    quote: first ? { mine: first.mine!.body, theirs: first.theirs!.body } : null,
  };
}

export const isQuiet = (r: Recap): boolean => r.total < 3;
