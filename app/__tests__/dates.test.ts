import * as fs from 'fs';
import * as path from 'path';

const mockRpc = jest.fn();
jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

import * as api from '../src/lib/datesApi';
import type { DateKit, DateKitDetail, DateNights } from '../src/lib/datesApi';
import {
  bothTimes, callFit, canPlan, costKey, DATE_NIGHTS_LIVE, dateClock, DATES_PART2_ROUTES, DATES_PART3_ROUTES, defaultPlanTime, filterKits, groupKits,
  planDays, planProblem, skippedDeck, swipeDeck, withDone, withLiked,
} from '../src/lib/dates';
import { friendlyError, errorCode } from '../src/lib/errors';
import { keysFor, qk } from '../src/sync/realtime';
import { zonedToInstant } from '../src/lib/visitLogic';

const kit = (id: string, over: Partial<DateKit> = {}): DateKit => ({
  id, slug: id, title: id, summary: null, minutes: 60, budget: 1, quiet: false, needs_kitchen: false, works_together: false,
  is_free: false, custom: false, playable: false, liked: null, matched: false, position: 1, art: null, ...over,
});
const nights = (kits: DateKit[], over: Partial<DateNights> = {}): DateNights => ({
  pro: false, can_plan_free: true, kits, planned: null, live: null, swipe_left: kits.filter((k) => k.liked === null).length, together: false, ...over,
});
const ids = (kits: DateKit[]) => kits.map((k) => k.id);

test('date nights are switched on', () => {
  expect([DATE_NIGHTS_LIVE, DATES_PART2_ROUTES, DATES_PART3_ROUTES]).toEqual([true, true, true]);
});

test('filters', () => {
  const all = [kit('a', { minutes: 30 }), kit('b', { budget: 0 }), kit('c', { quiet: true })];
  expect(ids(filterKits(all, 'all'))).toEqual(['a', 'b', 'c']);
  expect(ids(filterKits(all, 'short'))).toEqual(['a']);
  expect(ids(filterKits(all, 'free'))).toEqual(['b']);
  expect(ids(filterKits(all, 'quiet'))).toEqual(['c']);
});

test('groups: matched, mine, free, more, each date once, by position', () => {
  const groups = groupKits([
    kit('more', { position: 4 }), kit('free2', { is_free: true, position: 3 }), kit('free1', { is_free: true, position: 2 }),
    kit('own', { custom: true }), kit('both', { matched: true, is_free: true }),
  ]);
  expect(groups.map((g) => [g.key, ids(g.kits)])).toEqual([['matched', ['both']], ['mine', ['own']], ['free', ['free1', 'free2']], ['more', ['more']]]);
  expect(groupKits([])).toEqual([]);
});

test('cost words stay in range', () => {
  expect([costKey(0), costKey(3), costKey(9)]).toEqual(['dates.cost0', 'dates.cost3', 'dates.cost3']);
});

test('swipe deck holds the unanswered; the skipped round leaves out ones seen again', () => {
  const all = [kit('b', { position: 2 }), kit('a', { position: 1 }), kit('no', { liked: false }), kit('yes', { liked: true })];
  expect(ids(swipeDeck(all))).toEqual(['a', 'b']);
  expect(ids(skippedDeck(all))).toEqual(['no']);
  expect(skippedDeck(all, new Set(['no']))).toEqual([]);
});

test('optimistic like keeps the count and only the server sets a match', () => {
  const d = nights([kit('a'), kit('b')]);
  const liked = withLiked(d, 'a', true);
  expect(liked.swipe_left).toBe(1);
  expect(liked.kits[0]).toMatchObject({ liked: true, matched: false });
  expect(withLiked(liked, 'a', true, true).kits[0].matched).toBe(true);
  expect(withLiked(liked, 'a', null)).toMatchObject({ swipe_left: 2 });
  expect(withLiked(withLiked(d, 'a', true, true), 'a', false).kits[0].matched).toBe(false);
  expect(withLiked(d, 'missing', true)).toBe(d);
});

test('prep ticks', () => {
  const d = { my_done: [2] } as DateKitDetail;
  expect(withDone(d, 0, true).my_done).toEqual([0, 2]);
  expect(withDone(d, 2, true).my_done).toEqual([2]);
  expect(withDone(d, 2, false).my_done).toEqual([]);
});

describe('planning', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  test('limits: 5 minutes to 90 days', () => {
    const at = (ms: number) => planProblem(new Date(now.getTime() + ms), now);
    expect(at(5 * 60_000 - 1)).toBe('soon');
    expect(at(5 * 60_000)).toBeNull();
    expect(at(90 * 86_400_000)).toBeNull();
    expect(at(90 * 86_400_000 + 1)).toBe('far');
    expect(planProblem(new Date(NaN), now)).toBe('soon');
  });
  test('days run from today in my zone to the 90th', () => {
    const days = planDays(now, 'Pacific/Auckland'); // already the 25th there
    expect(days).toHaveLength(91);
    expect(days[0]).toEqual({ y: 2026, m: 12, d: 25 });
  });
  test('default is 8 pm, tomorrow once that has passed', () => {
    expect(defaultPlanTime(now, 'UTC')).toMatchObject({ d: 24, hour: 20 });
    expect(defaultPlanTime(now, 'Asia/Singapore')).toMatchObject({ d: 25, hour: 20 });
  });
  test('both local times, across a day change and a clock change', () => {
    const zones = { mine: 'Asia/Singapore', theirs: 'America/New_York' };
    const t = bothTimes(zonedToInstant({ y: 2027, m: 1, d: 2, hour: 8, minute: 0 }, zones.mine), zones);
    expect(t.theirs).toEqual({ y: 2027, m: 1, d: 1, hour: 19, minute: 0 });
    const lisbon = { mine: 'Asia/Singapore', theirs: 'Europe/Lisbon' };
    const at = (d: number) => bothTimes(zonedToInstant({ y: 2027, m: 3, d, hour: 20, minute: 0 }, lisbon.mine), lisbon).theirs.hour;
    expect([at(27), at(28)]).toEqual([12, 13]);
  });
  test('who is usually asleep', () => {
    const me = { tz: 'Asia/Singapore', sleepStart: '23:00', sleepEnd: '07:00' };
    const them = { tz: 'Europe/London', sleepStart: '23:00', sleepEnd: '07:00' };
    expect(callFit(new Date('2026-12-24T12:00:00Z'), me, them)).toBe('good'); // 20:00 and 12:00
    expect(callFit(new Date('2026-12-24T02:00:00Z'), me, them)).toBe('theyAsleep'); // 10:00 and 02:00
    expect(callFit(new Date('2026-12-24T18:00:00Z'), me, them)).toBe('youAsleep'); // 02:00 and 18:00
  });
  test('noon and midnight are spelled out on a 12 hour clock', () => {
    expect(dateClock({ hour: 12, minute: 0 }, false)).toBe('12:00 noon');
    expect(dateClock({ hour: 0, minute: 0 }, false)).toBe('12:00 midnight');
    expect(dateClock({ hour: 12, minute: 0 }, true)).toBe('12:00');
  });
  test('who may plan', () => {
    const plan = { id: 'p', kit_id: 'a', title: 'a', minutes: 30, planned_at: '', free_plan: true };
    expect(canPlan(nights([], { pro: true, can_plan_free: false }), { playable: false })).toBe(true);
    expect(canPlan(nights([]), { playable: true })).toBe(true);
    expect(canPlan(nights([]), { playable: false })).toBe(false);
    expect(canPlan(nights([], { can_plan_free: false }), { playable: true })).toBe(false);
    expect(canPlan(nights([], { can_plan_free: false, planned: plan }), { playable: true })).toBe(true);
  });
});

test('broadcasts refresh the dates queries', () => {
  expect(keysFor('dates_updated', 'c1')).toEqual([qk.dates('c1')]);
  expect(keysFor('pro_changed', 'c1')).toContainEqual(qk.dates('c1'));
});

test('errors', () => {
  expect(errorCode({ message: 'DATE_EXISTS' })).toBe('DATE_EXISTS');
  expect(errorCode({ message: 'DATE_LIVE' })).toBe('DATE_LIVE');
  expect(friendlyError({ message: 'NOT_FOUND' })).toBe('That one is gone now.');
});

test('every RPC sends the arguments in the contract', async () => {
  mockRpc.mockResolvedValue({ data: {}, error: null });
  const steps = [{ title: 't', kind: 'do' as const }];
  const cases: [() => Promise<unknown>, string, Record<string, unknown>?][] = [
    [api.getDateNights, 'get_date_nights'],
    [() => api.getDateKit('k'), 'get_date_kit', { p_kit: 'k' }],
    [() => api.setDatePrep('k', 1, true), 'date_prep_set', { p_kit: 'k', p_index: 1, p_done: true }],
    [() => api.likeDateKit('k', null), 'date_kit_like', { p_kit: 'k', p_liked: null }],
    [api.pickDateForUs, 'date_pick_for_us'],
    [() => api.planDate('i', 'k', 'at'), 'date_plan', { p_id: 'i', p_kit: 'k', p_at: 'at' }],
    [() => api.cancelDatePlan('i'), 'date_plan_cancel', { p_id: 'i' }],
    [() => api.startDate('i', 'k', true), 'date_start', { p_id: 'i', p_kit: 'k', p_wait: true }],
    [() => api.dateReady('i'), 'date_ready', { p_id: 'i' }],
    [() => api.dateBegin('i'), 'date_begin', { p_id: 'i' }],
    [() => api.dateStep('i', 1, 2), 'date_step', { p_id: 'i', p_from: 1, p_to: 2 }],
    [() => api.dateTimer('i', 3, 'pause'), 'date_timer', { p_id: 'i', p_step: 3, p_action: 'pause' }],
    [() => api.finishDate('i'), 'date_finish', { p_id: 'i' }],
    [() => api.getDateSession('i'), 'get_date_session', { p_id: 'i' }],
    [() => api.saveDate('i', 'm', 'c', null), 'date_save', { p_id: 'i', p_memory_id: 'm', p_caption: 'c', p_storage_path: null }],
    [api.getPastDates, 'get_past_dates'],
    [() => api.saveDateKit('i', 't', steps), 'date_kit_save', { p_id: 'i', p_title: 't', p_steps: steps }],
    [() => api.deleteDateKit('i'), 'date_kit_delete', { p_id: 'i' }],
    [api.getBucket, 'get_bucket'],
    [() => api.addWish('i', 't'), 'bucket_add', { p_id: 'i', p_title: 't' }],
    [() => api.setWishDone('i', true), 'bucket_done', { p_id: 'i', p_done: true }],
    [() => api.removeWish('i'), 'bucket_remove', { p_id: 'i' }],
    [() => api.linkVisitItem('v', 'w', null), 'visit_item_link', { p_item: 'v', p_wish: 'w', p_kit: null }],
    [() => api.bucketToVisit('v', 'w'), 'bucket_to_visit', { p_item_id: 'v', p_wish: 'w' }],
  ];
  for (const [call, name, args] of cases) {
    mockRpc.mockClear();
    await call();
    expect(mockRpc.mock.calls[0]).toEqual(args ? [name, args] : [name]);
  }
});

test('an RPC error is thrown, not read as empty', async () => {
  mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'NOT_PAIRED' } });
  await expect(api.getDateNights()).rejects.toEqual({ message: 'NOT_PAIRED' });
});

test('every entry outside the dates screens is behind DATE_NIGHTS_LIVE', () => {
  const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  for (const f of ['src/components/TogetherHub.tsx', 'app/(tabs)/index.tsx', 'src/components/TabletopToday.tsx', 'app/vault/index.tsx', 'app/vault/matches.tsx']) {
    for (const line of read(f).split('\n').filter((l) => /<(DateNightsTile|DateTonightCard|BucketEntry|GuidedRow)\b/.test(l))) expect(line).toContain('DATE_NIGHTS_LIVE');
  }
  expect(read('src/lib/datesHooks.ts').match(/enabled: /g)).toHaveLength(read('src/lib/datesHooks.ts').match(/enabled: DATE_NIGHTS_LIVE/g)!.length);
});

describe('part 3', () => {
  const { moveStep, stepTimer, cleanSteps, canSaveOwn, todayCard, wishCounts, takeOff, startId } = require('../src/lib/dates') as typeof import('../src/lib/dates');
  const zones = { mine: 'Asia/Singapore', theirs: 'Europe/Lisbon' };
  const planned = { id: 'p', kit_id: 'k', title: 't', minutes: 30, planned_at: '2026-12-24T12:00:00Z', free_plan: false }; // 20:00 SG

  test('starting the planned date uses its id; anything else a fresh one', () => {
    const fresh = jest.fn(() => 'new');
    expect(startId(planned, 'k', fresh)).toBe('p');
    expect(fresh).not.toHaveBeenCalled();
    expect(startId(planned, 'other', fresh)).toBe('new');
    expect(startId(null, 'k', fresh)).toBe('new');
  });

  test('steps move within the list only', () => {
    expect(moveStep(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveStep(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveStep(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });

  test('timers stay between 1 and 120 minutes', () => {
    expect(stepTimer(null, 1)).toBe(360);
    expect(stepTimer(60, -1)).toBe(60);
    expect(stepTimer(7200, 1)).toBe(7200);
    expect(stepTimer(90, -1)).toBe(60);
  });

  test('what is saved', () => {
    expect(cleanSteps([{ title: ' a ', kind: 'do', seconds: 90 }, { title: 'b', kind: 'timer', body: 'x', first: 'one' }])).toEqual([
      { title: 'a', body: null, kind: 'do', seconds: null }, { title: 'b', body: 'x', kind: 'timer', seconds: 300, first: 'one' },
    ]);
    const step = { title: 'a', kind: 'do' as const };
    expect(canSaveOwn('t', [step])).toBe(true);
    expect(canSaveOwn(' ', [step])).toBe(false);
    expect(canSaveOwn('t', [])).toBe(false);
    expect(canSaveOwn('t', Array(9).fill(step))).toBe(false);
  });

  test('today card: the day itself by my clock, tonight from 5 pm, gone two hours after', () => {
    expect(todayCard(planned, new Date('2026-12-24T01:00:00Z'), zones)).toMatchObject({ tonight: true, theirs: { hour: 12 } });
    expect(todayCard(planned, new Date('2026-12-23T12:00:00Z'), zones)).toBeNull();
    expect(todayCard(planned, new Date('2026-12-24T14:00:00Z'), zones)).toBeNull();
    expect(todayCard(planned, new Date('2026-12-24T01:00:00Z'), { mine: 'Europe/Lisbon', theirs: 'Asia/Singapore' })).toMatchObject({ tonight: false });
    expect(todayCard(null, new Date(), zones)).toBeNull();
  });

  test('wish counts and taking a wish off the visit', () => {
    const w = (done: boolean) => ({ id: 'w', title: 'Lights', by_me: true, done, on_visit: false });
    expect(wishCounts([w(true), w(false)])).toEqual({ total: 2, done: 1 });
    const items = [
      { id: 'own', body: 'My words', kind: 'idea', wish_id: 'w' }, { id: 'copy', body: 'Lights', kind: 'idea', wish_id: 'w' },
      { id: 'dated', body: 'Lights', kind: 'idea', wish_id: 'w', kit_id: 'k' }, { id: 'other', body: 'Lights', kind: 'idea', wish_id: null },
    ];
    expect(takeOff(items, w(false))).toEqual([{ id: 'own', remove: false, kitId: null }, { id: 'copy', remove: true, kitId: null }, { id: 'dated', remove: false, kitId: 'k' }]);
  });
});

describe('date pushes', () => {
  const { decideTapTarget, listenNotificationMatchesCouple } = require('../src/lib/notificationsLogic') as typeof import('../src/lib/notificationsLogic');
  const { linkAfterGate } = require('../src/gate') as typeof import('../src/gate');
  const facts = { now: 0, myId: 'me', proposals: null, letters: null, datesLive: true, liveRoute: true };
  const to = (data: Record<string, unknown>, over = {}) => decideTapTarget(data, { ...facts, ...over });

  test('planned and reminder go to the library with the session id', () => {
    for (const kind of ['date_planned', 'date_reminder']) expect(to({ kind, date_id: 's1' })).toEqual({ pathname: '/dates', params: { date: 's1' } });
  });
  test('started opens the live date once that screen exists', () => {
    expect(to({ kind: 'date_started', date_id: 's1' })).toEqual({ pathname: '/dates/live/s1' });
    expect(to({ kind: 'date_started', date_id: 's1' }, { liveRoute: false })).toEqual({ pathname: '/dates' });
  });
  test('a match with a kit opens the date; a Vault match is as before', () => {
    expect(to({ kind: 'date_match', kit_id: 'k9' })).toEqual({ pathname: '/dates/k9' });
    expect(to({ kind: 'date_match', card_id: 'c' })).toBeNull();
  });
  test('nothing changes while date nights are off', () => {
    for (const kind of ['date_planned', 'date_reminder', 'date_started', 'date_match']) expect(to({ kind, date_id: 's1', kit_id: 'k' }, { datesLive: false })).toBeNull();
  });
  test('another couple’s push is ignored', () => {
    expect(listenNotificationMatchesCouple({ kind: 'date_planned', couple_id: 'old' }, 'now')).toBe(false);
  });
  test('a date link opened while offline comes back, never when signed out', () => {
    const wanted = { pathname: '/dates/k1', segments: ['dates', '[id]'], params: { id: 'k1' } };
    const ok = { signedIn: true, coupleActive: true, needsProfile: false, welcomePending: false };
    expect(linkAfterGate(wanted, ok)).toEqual({ pathname: '/dates/k1', params: { id: 'k1' } });
    expect(linkAfterGate(wanted, { ...ok, signedIn: false })).toBeNull();
  });
});

describe('device test fixes', () => {
  const { startChoice, groupTitles, linksAfter, dateClockKept } = require('../src/lib/dates') as typeof import('../src/lib/dates');
  const { newerSession } = require('../src/lib/dateLive') as typeof import('../src/lib/dateLive');

  test('a live date changes what a date page offers', () => {
    const live = { id: 's', kit_id: 'k', title: 'Question night' };
    expect(startChoice(null, 'k')).toEqual({ kind: 'start' });
    expect(startChoice(live, 'k')).toEqual({ kind: 'thisOne', id: 's' });
    expect(startChoice(live, 'other')).toEqual({ kind: 'other', id: 's', title: 'Question night' });
  });

  test('runs of the same step title are one row', () => {
    expect(groupTitles(['a', 'a', 'b', 'b', 'b', 'a'])).toEqual([{ title: 'a', count: 2 }, { title: 'b', count: 3 }, { title: 'a', count: 1 }]);
    expect(groupTitles([])).toEqual([]);
  });

  test('changing one link keeps the fresh other one; a gone idea is null', () => {
    const items = [{ id: 'i', wish_id: 'w', kit_id: 'k' }];
    expect(linksAfter(items, 'i', 'wish', null)).toEqual({ wish: null, kit: 'k' });
    expect(linksAfter(items, 'i', 'date', 'k2')).toEqual({ wish: 'w', kit: 'k2' });
    expect(linksAfter(items, 'gone', 'date', null)).toBeNull();
  });

  test('an older answer never replaces a newer session', () => {
    const at = (s: number) => ({ server_now: `2026-12-24T10:00:0${s}Z`, s });
    expect(newerSession(at(2), at(1)).s).toBe(2);
    expect(newerSession(at(1), at(2)).s).toBe(2);
    expect(newerSession(undefined, at(1)).s).toBe(1);
  });

  test('the time does not break before pm', () => {
    expect(dateClockKept({ hour: 17, minute: 23 }, false)).toBe('5:23\u00a0pm');
    expect(dateClockKept({ hour: 12, minute: 0 }, false)).toBe('12:00\u00a0noon');
  });
});

test('only the reminders that will be sent are listed', () => {
  const { remindersFor } = require('../src/lib/dates') as typeof import('../src/lib/dates');
  const now = new Date('2026-12-24T10:00:00Z');
  const in_ = (ms: number) => remindersFor(new Date(now.getTime() + ms), now);
  expect(in_(24 * 3_600_000 + 1)).toEqual({ day: true, hour: true });
  expect(in_(24 * 3_600_000)).toEqual({ day: false, hour: true });
  expect(in_(3_600_000)).toEqual({ day: false, hour: true });
  expect(in_(3_600_000 - 1)).toEqual({ day: false, hour: false });
});
