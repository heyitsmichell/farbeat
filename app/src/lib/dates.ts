// Pure rules for date nights: filters, grouping, the swipe deck, planning times. No React, no storage.
import type { CustomStep, DateKit, DateKitDetail, DateNights, PlannedDate, Wish } from './datesApi';
import { formatClockMinutes } from './clockFormat';
import { isInsideCallWindow, type Person } from './callWindow';
import { addDays, instantToZoned, zonedToInstant, type DateParts, type VisitParts, type Zones } from './visitLogic';

/** On since 2026-12-24 (migration 0049 is live). False hides every way in, and /dates sends you to Together. */
export const DATE_NIGHTS_LIVE: boolean = true;
/** Part 2 (/dates/live/[id]): "Start now" and "Carry on" stay hidden until that screen exists. */
export const DATES_PART2_ROUTES: boolean = true;
/** Part 3 (/dates/new, /dates/past, /dates/edit): "Make your own", "Past dates" and "Edit" stay hidden until then. */
export const DATES_PART3_ROUTES: boolean = true;

// ---- library
export const FILTERS = ['all', 'short', 'free', 'quiet'] as const;
export type DateFilter = (typeof FILTERS)[number];
export const SHORT_MINUTES = 30;

export function filterKits(kits: DateKit[], filter: DateFilter): DateKit[] {
  if (filter === 'short') return kits.filter((k) => k.minutes <= SHORT_MINUTES);
  if (filter === 'free') return kits.filter((k) => k.budget === 0);
  if (filter === 'quiet') return kits.filter((k) => k.quiet);
  return kits;
}

const byPosition = (a: DateKit, b: DateKit) => a.position - b.position || a.title.localeCompare(b.title);

export type GroupKey = 'matched' | 'mine' | 'free' | 'more';
/** You both liked, Made by you, Free for you both, More date nights. Each date is in one group; empty groups are left out. */
export function groupKits(kits: DateKit[]): { key: GroupKey; kits: DateKit[] }[] {
  const groups: Record<GroupKey, DateKit[]> = { matched: [], mine: [], free: [], more: [] };
  for (const k of [...kits].sort(byPosition)) groups[k.matched ? 'matched' : k.custom ? 'mine' : k.is_free ? 'free' : 'more'].push(k);
  return (['matched', 'mine', 'free', 'more'] as const).filter((key) => groups[key].length).map((key) => ({ key, kits: groups[key] }));
}

export const costKey = (budget: number): 'dates.cost0' | 'dates.cost1' | 'dates.cost2' | 'dates.cost3' =>
  (['dates.cost0', 'dates.cost1', 'dates.cost2', 'dates.cost3'] as const)[Math.min(3, Math.max(0, Math.round(budget) || 0))];

// ---- swipe deck
/** Dates I have not answered yet, in library order. */
export const swipeDeck = (kits: DateKit[]): DateKit[] => kits.filter((k) => k.liked === null).sort(byPosition);
/** The ones I said no to, leaving out those already seen again in this round. */
export const skippedDeck = (kits: DateKit[], seen: ReadonlySet<string> = new Set()): DateKit[] =>
  kits.filter((k) => k.liked === false && !seen.has(k.id)).sort(byPosition);

// ---- optimistic changes
/** My like on one date. A match is only ever set by the server; taking a like back removes it. */
export function withLiked(data: DateNights, kitId: string, liked: boolean | null, matched?: boolean): DateNights {
  const old = data.kits.find((k) => k.id === kitId);
  if (!old) return data;
  const left = data.swipe_left + (old.liked === null && liked !== null ? -1 : old.liked !== null && liked === null ? 1 : 0);
  return {
    ...data,
    swipe_left: Math.max(0, left),
    kits: data.kits.map((k) => (k.id === kitId ? { ...k, liked, matched: liked === true ? matched ?? k.matched : false } : k)),
  };
}

export function withDone(detail: DateKitDetail, index: number, done: boolean): DateKitDetail {
  const rest = detail.my_done.filter((i) => i !== index);
  return { ...detail, my_done: done ? [...rest, index].sort((a, b) => a - b) : rest };
}

// ---- planning
export const PLAN_MIN_AHEAD_MS = 5 * 60_000;
export const PLAN_MAX_DAYS = 90;

export type PlanProblem = 'soon' | 'far';
export function planProblem(at: Date, now: Date): PlanProblem | null {
  const ahead = at.getTime() - now.getTime();
  if (!(ahead >= PLAN_MIN_AHEAD_MS)) return 'soon';
  return ahead > PLAN_MAX_DAYS * 86_400_000 ? 'far' : null;
}

const dateOnly = (p: DateParts): DateParts => ({ y: p.y, m: p.m, d: p.d });
export const dateKey = (p: DateParts): string => `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
export const weekdayIndex = (p: DateParts): number => new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();

/** Today to the last day a date can be planned on, in my zone. */
export function planDays(now: Date, tz: string): DateParts[] {
  const today = instantToZoned(now, tz);
  return Array.from({ length: PLAN_MAX_DAYS + 1 }, (_, i) => dateOnly(addDays(today, i)));
}

/** 8 pm today, or tomorrow once that is too close. */
export function defaultPlanTime(now: Date, tz: string): VisitParts {
  const today: VisitParts = { ...instantToZoned(now, tz), hour: 20, minute: 0 };
  return planProblem(zonedToInstant(today, tz), now) ? addDays(today, 1) : today;
}

export function bothTimes(at: Date, zones: Zones): { mine: VisitParts; theirs: VisitParts } {
  return { mine: instantToZoned(at, zones.mine), theirs: instantToZoned(at, zones.theirs) };
}

export type CallFit = 'good' | 'theyAsleep' | 'youAsleep';
/** Same rule as "good time to call": both awake. */
export function callFit(at: Date, me: Person, partner: Person): CallFit {
  if (isInsideCallWindow(at, me, partner)) return 'good';
  return isInsideCallWindow(at, partner, partner) ? 'youAsleep' : 'theyAsleep';
}

/** "8:00 pm", with "12:00 noon" and "12:00 midnight" spelled out on a 12 hour clock. */
export function dateClock(p: { hour: number; minute: number }, use24: boolean): string {
  const mins = p.hour * 60 + p.minute;
  if (!use24 && mins === 720) return '12:00 noon';
  if (!use24 && mins === 0) return '12:00 midnight';
  return formatClockMinutes(mins, use24);
}

/** Pro, or the free plan on a playable date. Moving the free plan that already exists stays free. */
export const canPlan = (n: Pick<DateNights, 'pro' | 'can_plan_free' | 'planned'>, kit: Pick<DateKit, 'playable'>): boolean =>
  n.pro || (kit.playable && (n.can_plan_free || !!n.planned?.free_plan));

// ---- own dates
export const STEPS_MAX = 8;
export const OWN_TITLE_MAX = 80;
export const STEP_TITLE_MAX = 60;
export const TIMER_DEFAULT_S = 300;
export const TIMER_MAX_S = 7200;

export const stepMinutes = (seconds: number | null | undefined): number => Math.max(1, Math.ceil((seconds || TIMER_DEFAULT_S) / 60));
/** One minute more or less, between 1 and 120. */
export const stepTimer = (seconds: number | null | undefined, dir: 1 | -1): number => Math.min(TIMER_MAX_S, Math.max(60, (stepMinutes(seconds) + dir) * 60));

/** Moves one step up or down; at either end the list is returned as it was. */
export function moveStep<T>(steps: T[], index: number, dir: 1 | -1): T[] {
  const to = index + dir;
  if (index < 0 || index >= steps.length || to < 0 || to >= steps.length) return steps;
  const out = [...steps];
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}

/** What is sent: trimmed words, and seconds only on a timer. Words and turn the editor does not show are kept. */
export function cleanSteps(steps: CustomStep[]): CustomStep[] {
  return steps.map((s) => ({
    title: s.title.trim(), body: s.body ?? null, kind: s.kind, seconds: s.kind === 'timer' ? s.seconds ?? TIMER_DEFAULT_S : null,
    ...(s.first ? { first: s.first } : {}),
  }));
}

export const canSaveOwn = (title: string, steps: CustomStep[]): boolean =>
  !!title.trim() && steps.length >= 1 && steps.length <= STEPS_MAX && steps.every((s) => !!s.title.trim());

// ---- today's date
/** Only on the day itself, by my clock. "Tonight" from 5 pm on. */
export function todayCard(planned: PlannedDate | null | undefined, now: Date, zones: Zones): { tonight: boolean; mine: VisitParts; theirs: VisitParts } | null {
  if (!planned) return null;
  const at = new Date(planned.planned_at);
  if (!(now.getTime() < at.getTime() + 2 * 3_600_000)) return null;
  const t = bothTimes(at, zones);
  if (dateKey(t.mine) !== dateKey(instantToZoned(now, zones.mine))) return null;
  return { tonight: t.mine.hour >= 17, ...t };
}

// ---- bucket list
export const WISH_MAX = 120;
export const wishCounts = (wishes: Wish[]): { total: number; done: number } => ({ total: wishes.length, done: wishes.filter((w) => w.done).length });

type LinkedItem = { id: string; body: string; kind: string; wish_id?: string | null; kit_id?: string | null };
/**
 * Taking a wish off the visit. An idea that is only the wish itself goes; an idea with its own words
 * (or a date night linked) stays and just loses the link.
 */
export function takeOff(items: LinkedItem[], wish: { id: string; title: string }): { id: string; remove: boolean; kitId: string | null }[] {
  return items.filter((i) => i.kind === 'idea' && i.wish_id === wish.id)
    .map((i) => ({ id: i.id, remove: !i.kit_id && i.body === wish.title.slice(0, 120).trim(), kitId: i.kit_id ?? null }));
}

/** Starting the planned date must use its own id, or the plan stays behind. `fresh` is kept by the caller until it works. */
export const startId = (planned: PlannedDate | null | undefined, kitId: string, fresh: () => string): string =>
  (planned && planned.kit_id === kitId ? planned.id : fresh());

/** dateClock that a narrow line cannot break between the time and "pm", "noon" or "midnight". */
export const dateClockKept = (p: { hour: number; minute: number }, use24: boolean): string => dateClock(p, use24).replace(/ /g, '\u00a0');

/**
 * What a date's page offers while a date is live. Starting another one would only hand back the running
 * date, so it is offered by name instead.
 */
export type StartChoice = { kind: 'start' } | { kind: 'thisOne'; id: string } | { kind: 'other'; id: string; title: string };
export function startChoice(live: { id: string; kit_id: string | null; title: string } | null | undefined, kitId: string): StartChoice {
  if (!live) return { kind: 'start' };
  return live.kit_id === kitId ? { kind: 'thisOne', id: live.id } : { kind: 'other', id: live.id, title: live.title };
}

/** Steps in a row with the same title become one row with a count. */
export function groupTitles(titles: string[]): { title: string; count: number }[] {
  const out: { title: string; count: number }[] = [];
  for (const title of titles) {
    const last = out[out.length - 1];
    if (last && last.title === title) last.count += 1; else out.push({ title, count: 1 });
  }
  return out;
}

/**
 * An idea's two links with one of them changed, from a fresh copy of the list: the server sets both
 * columns at once, so the other one must not be stale. Null when the idea is gone.
 */
export function linksAfter(items: { id: string; wish_id?: string | null; kit_id?: string | null }[], itemId: string, kind: 'wish' | 'date', value: string | null): { wish: string | null; kit: string | null } | null {
  const item = items.find((i) => i.id === itemId);
  if (!item) return null;
  return { wish: kind === 'wish' ? value : item.wish_id ?? null, kit: kind === 'date' ? value : item.kit_id ?? null };
}

/** The reminders the server will send for a time: the day before needs more than 24 hours, the hour before at least 1. */
export function remindersFor(at: Date, now: Date): { day: boolean; hour: boolean } {
  const ahead = at.getTime() - now.getTime();
  return { day: ahead > 24 * 3_600_000, hour: ahead >= 3_600_000 };
}

/** The swipe card in the height left between the header and the buttons: how tall at least, and how wide its art. */
export function swipeCardFit(free: number, roomy: boolean, other = 220): { minHeight: number; artWidth: number } {
  const minHeight = Math.max(0, Math.min(free, roomy ? 440 : 360));
  // `other` is everything but the drawing (250 x 150): words, chips and padding, measured once on screen.
  const art = Math.min(260, Math.floor(((free - other) * 5) / 3));
  return { minHeight, artWidth: art < 80 ? 0 : art };
}
