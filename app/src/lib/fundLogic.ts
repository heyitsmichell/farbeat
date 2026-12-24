// Pure rules for fund amounts, retries, undo and reached states.
import type { FundEntry, FundView } from './fundApi';
import { formatMoney } from './money';

export function isDroppedConnection(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  const value = error as { message?: unknown; code?: unknown; status?: unknown; statusCode?: unknown } | null;
  if (!value || typeof value !== 'object' || value.code) return false;
  if (typeof value.status === 'number' || typeof value.statusCode === 'number') return false;
  return typeof value.message === 'string'
    && /network request failed|failed to fetch|network error|load failed|fetch failed|connection (?:lost|closed|reset)|abort/i.test(value.message);
}

export async function retryDroppedConnection<T>(call: () => Promise<T>, wait?: (ms: number) => Promise<void>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!isDroppedConnection(error)) throw error;
    const pause = wait ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    await pause(600);
    return call();
  }
}

export function canUndoFundEntry(entry: Pick<FundEntry, 'can_undo' | 'created_at'>, now = Date.now()): boolean {
  const created = Date.parse(entry.created_at);
  return entry.can_undo && Number.isFinite(created) && now - created < 86_400_000;
}

export function newestOwnEntry<T extends Pick<FundEntry, 'user_id' | 'created_at'>>(entries: T[], myId: string): T | null {
  return entries
    .filter((entry) => entry.user_id === myId)
    .slice()
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null;
}

export function fundEntryDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  if (today === day) return 'Today';
  // The previous calendar date, not 24 hours back: a clock change makes a day 23 or 25 hours.
  if (day === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime()) return 'Yesterday';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(date);
}

export function fundEntryLine(entry: FundEntry, myId: string, partner: string, currency: string, hidden: boolean, now = new Date()): string {
  const who = entry.user_id === myId ? 'You' : partner || 'They';
  const date = fundEntryDate(entry.created_at, now);
  return hidden ? `${who} · ${date}` : `${who} · ${formatMoney(entry.amount_minor, currency)} · ${date}`;
}

export type ReachedState = 'book' | 'see-visit' | 'plan' | 'not-loaded';
export function reachedState(visit: { status: string; arrive_at: string; leave_at: string | null } | null, loaded: boolean, now = Date.now()): ReachedState {
  if (!loaded) return 'not-loaded';
  if (!visit || Date.parse(visit.arrive_at) <= now || (visit.leave_at && Date.parse(visit.leave_at) <= now)) return 'plan';
  return visit.status === 'booked' ? 'see-visit' : 'book';
}

export function planNeedsFresh(visit: { arrive_at: string } | null, hasLastVisit: boolean, now = Date.now()): boolean {
  return hasLastVisit || (!!visit && Date.parse(visit.arrive_at) <= now);
}

export function landedEntry(view: FundView, id: string): boolean {
  return view.entries.some((entry) => entry.id === id);
}

// False when the saved entry holds other content than this try sent. A hidden amount is not compared.
export function landedAsSent(view: FundView, id: string, amountMinor: number, note: string | null): boolean {
  const entry = view.entries.find((item) => item.id === id);
  return !!entry && (entry.note || null) === note && (entry.amount_minor === null || entry.amount_minor === amountMinor);
}

export function fundTileText(fund: { percent: number } | null, unavailable: boolean): string {
  if (!fund) return unavailable ? 'Open' : 'Start saving together';
  return fund.percent >= 100 ? 'You made it' : `${fund.percent}% saved`;
}

export function fundEditChanges(current: { title: string; targetMinor: number | null; currency: string; percentOnly: boolean }, original: { title: string; targetMinor: number | null; currency: string; percentOnly: boolean }, setup: boolean) {
  const currencyChanged = current.currency !== original.currency;
  return {
    title: current.title !== original.title ? current.title : null,
    targetMinor: setup || currencyChanged || current.targetMinor !== original.targetMinor ? current.targetMinor : null,
    currency: setup || currencyChanged ? current.currency : null,
    percentOnly: setup || current.percentOnly !== original.percentOnly ? current.percentOnly : null,
  };
}

export function fundTargetValid(input: { isSetup: boolean; target: string; parsed: number | null; canKeepHiddenTarget: boolean; needsTarget: boolean }): boolean {
  if (input.target) return input.parsed !== null && input.parsed >= 100 && input.parsed <= 10_000_000_000;
  return !input.isSetup && input.canKeepHiddenTarget && !input.needsTarget;
}
