// v2 "Together" pure logic: types, payload parsers, server-time countdown math, proposal status, ritual timer, call slots.
// No React, no network. See docs/CONTRACTS.md 'v2 "Together"'.
import { clockLabel, type CallWindow } from './callWindow';
import { formatClockMinutes } from './clockFormat';
import { localMinutes, parseClock } from './time';

const isObj = (p: unknown): p is Record<string, unknown> => !!p && typeof p === 'object';
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

// ---------------------------------------------------------------- types
export type CallStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';
export type CallProposal = { id: string; proposer_id: string; recipient_id: string; at: string; note: string | null; status: CallStatus; created_at: string; responded_at: string | null };
export type WatchStatus = 'queued' | 'watching' | 'watched';
export type WatchItem = { id: string; added_by: string; title: string; note: string | null; status: WatchStatus; position: number; created_at: string; updated_at: string };
export type RitualKind = 'tea' | 'cook' | 'song' | 'moon';
export type RitualSession = { id: string; kind: RitualKind; started_by: string; started_at: string; joined_by: string | null; joined_at: string | null; ended_at: string | null };
export type Mission = { mission_id: string; body: string; week_start: string; swaps: number; done_at: string | null };
export type PartnerMission = { week_start: string; assigned: boolean; done_at: string | null };
export type LikesProfile = { user_id: string; sizes: Record<string, string>; always_yes: string | null; ideal_date: string | null; updated_at?: string };
export type WishItem = { id: string; owner_id: string; text: string; created_at: string; claimed_by_me: boolean };
export type SleepSession = { id: string; started_by: string; started_at: string; ended_at: string; both_present: boolean };
export type MorningVoice = { id: string; sender_id: string; recipient_id: string; storage_path: string; duration_ms: number; deliver_after: string; released_at: string | null; superseded_at: string | null; played_at: string | null; created_at: string };
export type Doodle = { id: string; sender_id: string; kind: 'svg' | 'photo'; svg: unknown | null; photo_path: string | null; caption: string | null; created_at: string };

export const RITUAL_KINDS: RitualKind[] = ['tea', 'cook', 'song', 'moon'];
export const RITUAL_COPY: Record<RitualKind, { label: string; title: string; cargo: string }> = {
  tea: { label: 'Tea', title: 'Tea at the same time', cargo: 'a tea bag' },
  cook: { label: 'Cook the same thing', title: 'Cooking the same thing', cargo: 'a sticker heart' },
  song: { label: 'Same song', title: 'Listening to the same song', cargo: 'a ribbon' },
  moon: { label: 'Same moon', title: 'Looking at the same moon', cargo: 'a moon charm' },
};
export const isRitualKind = (k: unknown): k is RitualKind => RITUAL_KINDS.includes(k as RitualKind);
/** Minimum joined time before the plane picks up cargo (backend rule). */
export const RITUAL_MIN_SECONDS = 60;
/** Server lead between start_watch_countdown and starts_at. */
export const COUNTDOWN_LEAD_MS = 5000;
export const WATCH_TITLE_MAX = 80;
export const CALL_NOTE_MAX = 80;

// ---------------------------------------------------------------- broadcast payload parsers
export type VoiceReadyEvent = { id: string; senderId: string; recipientId: string; deliverAfter: string; state: 'queued' | 'ready' };
export function parseVoiceReady(p: unknown): VoiceReadyEvent | null {
  if (!isObj(p)) return null;
  const id = str(p.id), s = str(p.sender_id), r = str(p.recipient_id), d = str(p.deliver_after);
  if (!id || !s || !r || !d || (p.state !== 'queued' && p.state !== 'ready')) return null;
  return { id, senderId: s, recipientId: r, deliverAfter: d, state: p.state };
}
export function parseVoicePlayed(p: unknown): { id: string; recipientId: string; playedAt: string } | null {
  if (!isObj(p)) return null;
  const id = str(p.id), r = str(p.recipient_id), t = str(p.played_at);
  return id && r && t ? { id, recipientId: r, playedAt: t } : null;
}
export type CallProposalEvent = { id: string; proposerId: string; at: string; note: string | null; status: CallStatus; replaces: string | null };
export function parseCallProposal(p: unknown): CallProposalEvent | null {
  if (!isObj(p)) return null;
  const id = str(p.id), pr = str(p.proposer_id), at = str(p.at);
  const st = p.status;
  if (!id || !pr || !at || !(st === 'pending' || st === 'accepted' || st === 'declined' || st === 'cancelled')) return null;
  return { id, proposerId: pr, at, note: str(p.note), status: st, replaces: str(p.replaces) };
}
export type WatchCountdownEvent = { itemId: string; startsAt: string; startedBy: string };
export function parseWatchCountdown(p: unknown): WatchCountdownEvent | null {
  if (!isObj(p)) return null;
  const i = str(p.item_id), s = str(p.starts_at), b = str(p.started_by);
  return i && s && b && Number.isFinite(Date.parse(s)) ? { itemId: i, startsAt: s, startedBy: b } : null;
}
export function parseWatchItemEvent(p: unknown): { id: string; change: 'added' | 'updated' | 'removed' } | null {
  if (!isObj(p)) return null;
  const id = str(p.id);
  return id && (p.change === 'added' || p.change === 'updated' || p.change === 'removed') ? { id, change: p.change } : null;
}
export type RitualEvent = { id: string; kind: RitualKind; state: 'started' | 'joined' | 'ended'; startedBy: string | null; joinedBy: string | null; cargo: string | null };
export function parseRitualEvent(p: unknown): RitualEvent | null {
  if (!isObj(p)) return null;
  const id = str(p.id);
  if (!id || !isRitualKind(p.kind) || !(p.state === 'started' || p.state === 'joined' || p.state === 'ended')) return null;
  return { id, kind: p.kind, state: p.state, startedBy: str(p.started_by), joinedBy: str(p.joined_by), cargo: str(p.cargo) };
}
export function parseMissionDone(p: unknown): { userId: string; weekStart: string } | null {
  if (!isObj(p)) return null;
  const u = str(p.user_id), w = str(p.week_start);
  return u && w ? { userId: u, weekStart: w } : null;
}
export function parseDoodleEvent(p: unknown): { id: string; senderId: string; kind: 'svg' | 'photo'; caption: string | null } | null {
  if (!isObj(p)) return null;
  const id = str(p.id), s = str(p.sender_id);
  return id && s && (p.kind === 'svg' || p.kind === 'photo') ? { id, senderId: s, kind: p.kind, caption: str(p.caption) } : null;
}

// ---------------------------------------------------------------- server clock + countdown
/**
 * Estimate (server - local) in ms. start_watch_countdown returns starts_at = server now + lead, so the server
 * clock at reply time is starts_at - lead; compare with the midpoint of my request. For the partner, the broadcast
 * is emitted right then, so receipt time stands in for the midpoint (error = network latency).
 */
export function clockOffset(startsAtMs: number, sentMs: number, recvMs: number = sentMs, leadMs: number = COUNTDOWN_LEAD_MS): number {
  return (startsAtMs - leadMs) - (sentMs + recvMs) / 2;
}

export type CountdownPhase = 'ready' | 'count' | 'play' | 'done';
export type CountdownView = { phase: CountdownPhase; n: number; msToNextTick: number; remainingMs: number };
/** Ticks 3-2-1 over the last 3 s before starts_at, "Play" for 3 s after. `ready` = the short lead-in before 3. */
export function countdownView(startsAtMs: number, nowMs: number, offsetMs = 0): CountdownView {
  const remaining = startsAtMs - (nowMs + offsetMs);
  if (remaining > 3000) return { phase: 'ready', n: 3, msToNextTick: remaining - 3000, remainingMs: remaining };
  if (remaining > 0) {
    const n = Math.ceil(remaining / 1000);
    return { phase: 'count', n, msToNextTick: remaining - (n - 1) * 1000, remainingMs: remaining };
  }
  if (remaining > -3000) return { phase: 'play', n: 0, msToNextTick: 3000 + remaining, remainingMs: remaining };
  return { phase: 'done', n: 0, msToNextTick: 0, remainingMs: remaining };
}
/** Progress 1 -> 0 of the ring across the 3 s count. */
export const ringProgress = (v: CountdownView) => (v.phase === 'ready' ? 1 : v.phase === 'count' ? Math.max(0, Math.min(1, v.remainingMs / 3000)) : 0);

// ---------------------------------------------------------------- call proposals
export type ProposalState = CallStatus | 'expired' | 'past';
/** Pending proposals whose time has gone are "expired"; accepted ones are "past" an hour after they start. */
export function proposalState(p: Pick<CallProposal, 'status' | 'at'>, now: Date): ProposalState {
  const at = Date.parse(p.at);
  if (p.status === 'pending' && at <= now.getTime()) return 'expired';
  if (p.status === 'accepted' && at + 3_600_000 <= now.getTime()) return 'past';
  return p.status;
}
export type CallBoard = { incoming: CallProposal | null; mine: CallProposal | null; accepted: CallProposal | null };
/** What the screen shows: partner's live pending ask, my live pending ask, the next accepted call. */
export function callBoard(list: CallProposal[], userId: string, now: Date): CallBoard {
  const live = (p: CallProposal) => { const s = proposalState(p, now); return s === 'pending' || s === 'accepted'; };
  const sorted = list.filter(live).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return {
    incoming: sorted.find((p) => p.status === 'pending' && p.recipient_id === userId) ?? null,
    mine: sorted.find((p) => p.status === 'pending' && p.proposer_id === userId) ?? null,
    accepted: sorted.find((p) => p.status === 'accepted') ?? null,
  };
}

export type CallSlot = { at: Date; label: string; partnerLabel: string };
const DAY = 1440;
/** Instant for `min` minutes after MY local midnight, `dayOffset` days from today (DST drift ignored). */
export function instantAt(now: Date, myTz: string, min: number, dayOffset = 0): Date {
  const nowMin = localMinutes(now, myTz);
  const base = now.getTime() - (now.getTime() % 60_000);
  return new Date(base + (dayOffset * DAY + (min - nowMin)) * 60_000);
}
export function dayLabel(now: Date, at: Date, tz: string): string {
  const fmt = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const diff = Math.round((Date.parse(fmt(at)) - Date.parse(fmt(now))) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(at);
}
/** "8:00 pm" for today, "Sat 10:00 am" otherwise, on `tz`'s clock. */
export function slotLabel(now: Date, at: Date, tz: string, use24 = false): string {
  const t = clockLabel(localMinutes(at, tz), use24);
  const d = dayLabel(now, at, tz);
  return d === 'Today' ? t : `${d} ${t}`;
}
/** Up to `max` half-hour starts inside today's shared window, spread across it, at least 15 min from now. */
export function suggestSlots(now: Date, w: CallWindow, myTz: string, partnerTz: string, max = 4, use24 = false): CallSlot[] {
  const cands: number[] = [];
  const first = Math.ceil((w.nowMin + 15) / 30) * 30;
  for (const r of w.shared) {
    for (let m = Math.max(first, Math.ceil(r.start / 30) * 30); m + 30 <= r.end; m += 30) cands.push(m);
  }
  let picks = cands;
  if (cands.length > max) picks = Array.from({ length: max }, (_, i) => cands[Math.round((i * (cands.length - 1)) / (max - 1))]);
  return picks.map((m) => { const at = instantAt(now, myTz, m); return { at, label: slotLabel(now, at, myTz, use24), partnerLabel: slotLabel(now, at, partnerTz, use24) }; });
}
/** Best window as clock ranges on each person's own clock. */
export function windowInBothZones(now: Date, w: CallWindow, myTz: string, partnerTz: string, use24 = false): { mine: string; theirs: string } | null {
  if (!w.best) return null;
  const a = instantAt(now, myTz, w.best.start); const b = instantAt(now, myTz, w.best.end);
  const range = (tz: string) => `${clockLabel(localMinutes(a, tz), use24)}–${clockLabel(localMinutes(b, tz), use24)}`;
  return { mine: range(myTz), theirs: range(partnerTz) };
}
export const trimNote = (s: string): string | null => { const t = s.trim().slice(0, CALL_NOTE_MAX); return t || null; };

// ---------------------------------------------------------------- watch list
/** Open list first (watching, then queued by position/creation), watched last. */
export function sortWatch(items: WatchItem[]): WatchItem[] {
  const rank: Record<WatchStatus, number> = { watching: 0, queued: 1, watched: 2 };
  return [...items].sort((a, b) => rank[a.status] - rank[b.status] || a.position - b.position || Date.parse(a.created_at) - Date.parse(b.created_at));
}
export const validWatchTitle = (s: string) => { const t = s.trim(); return t.length >= 1 && t.length <= WATCH_TITLE_MAX; };

// ---------------------------------------------------------------- rituals
export type RitualPhase = 'none' | 'waiting' | 'together' | 'ended';
export function ritualPhase(r: RitualSession | null | undefined): RitualPhase {
  if (!r) return 'none';
  if (r.ended_at) return 'ended';
  return r.joined_at ? 'together' : 'waiting';
}
/** Whole seconds both have been here (0 until joined; capped at ended_at). */
export function ritualElapsedSec(r: Pick<RitualSession, 'joined_at' | 'ended_at'>, nowMs: number): number {
  if (!r.joined_at) return 0;
  const end = r.ended_at ? Date.parse(r.ended_at) : nowMs;
  return Math.max(0, Math.floor((end - Date.parse(r.joined_at)) / 1000));
}
export function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60);
  const mm = String(m).padStart(2, '0'); const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
export const ritualEarnsCargo = (sec: number) => sec >= RITUAL_MIN_SECONDS;
/** Open session = not ended and not older than the server's 6 h auto-close. */
export const isOpenRitual = (r: RitualSession, nowMs: number) => !r.ended_at && nowMs - Date.parse(r.started_at) < 6 * 3_600_000;

/** Hub tile line for the ritual card. */
export function ritualLine(r: RitualSession | null, userId: string | undefined, partnerName: string): string {
  const ph = ritualPhase(r);
  if (!r || ph === 'none' || ph === 'ended') return 'Tea, a song, the moon';
  const kind = RITUAL_COPY[r.kind].label.toLowerCase();
  if (ph === 'together') return `You and ${partnerName}: ${kind}`;
  return r.started_by === userId ? `Waiting for ${partnerName}` : `${partnerName} started ${kind}. Tap in`;
}

/** Together tile subtitle: "Mika wakes at 7:30 am". Null when the partner has no sleep_end. */
export function wakesAtLine(name: string, sleepEnd: string | null | undefined, use24: boolean): string | null {
  if (!sleepEnd) return null;
  return `${name} wakes at ${formatClockMinutes(parseClock(sleepEnd), use24)}`;
}
