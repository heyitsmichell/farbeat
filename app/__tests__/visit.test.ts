jest.mock('../src/lib/mmkv', () => ({ prefs: { getString: jest.fn(), set: jest.fn(), getBool: jest.fn(), remove: jest.fn() }, storage: {} }));
jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));
import { keysFor, EVENTS, qk } from '../src/sync/realtime';
import { ERROR_COPY, friendlyError } from '../src/lib/errors';
import { daysToGo } from '../src/lib/bedtime';
import { notifyRows } from '../src/lib/prefsLogic';
import { decideTapTarget, isTargetAlreadyOnTop, listenNotificationMatchesCouple } from '../src/lib/notificationsLogic';
import {
  defaultArrive, defaultLeave, draftFromVisit, draftInstants, homeTimes, ideasCount, instantToZoned, isDirty, newDraft, nightsBetween, sortIdeas, stayDayLabel,
  countedTraveler, landingLine, planeEnds, tripPhase, validateDraft, withTraveler, zoneFor, zonedToInstant, type VisitFields, type VisitParts,
} from '../src/lib/visitLogic';
import { t } from '../src/i18n';

const SG = 'Asia/Singapore';
const LIS = 'Europe/Lisbon';
const P = (y: number, m: number, d: number, hour = 12, minute = 0): VisitParts => ({ y, m, d, hour, minute });
const iso = (p: VisitParts, tz: string) => zonedToInstant(p, tz).toISOString();
const zones = { mine: SG, theirs: LIS };

describe('zoned wall time', () => {
  it('matches the frames: Singapore times shown in Lisbon', () => {
    const arrive = zonedToInstant(P(2026, 12, 24, 18, 40), SG);
    const leave = zonedToInstant(P(2027, 1, 2, 11, 15), SG);
    expect(instantToZoned(arrive, LIS)).toEqual(P(2026, 12, 24, 10, 40));
    expect(instantToZoned(leave, LIS)).toEqual(P(2027, 1, 2, 3, 15));
    expect(nightsBetween(arrive, leave, SG)).toBe(9);
    expect(homeTimes(arrive, SG, 'partner', zones)).toEqual([{ who: 'partner', parts: P(2026, 12, 24, 10, 40), otherDay: false }]);
  });
  it('London: skipped time moves forward, repeated time takes the first', () => {
    expect(iso(P(2027, 3, 28, 1, 30), 'Europe/London')).toBe('2027-03-28T01:30:00.000Z'); // 02:30 BST
    expect(iso(P(2027, 10, 31, 1, 30), 'Europe/London')).toBe('2027-10-31T00:30:00.000Z'); // BST, the first one
    expect(iso(P(2027, 3, 28, 0, 30), 'Europe/London')).toBe('2027-03-28T00:30:00.000Z');
    expect(iso(P(2027, 10, 31, 2, 30), 'Europe/London')).toBe('2027-10-31T02:30:00.000Z');
  });
  it('New York: both changes', () => {
    expect(iso(P(2027, 3, 14, 2, 30), 'America/New_York')).toBe('2027-03-14T07:30:00.000Z'); // 03:30 EDT
    expect(iso(P(2027, 11, 7, 1, 30), 'America/New_York')).toBe('2027-11-07T05:30:00.000Z'); // EDT, the first one
    expect(iso(P(2027, 3, 14, 12), 'America/New_York')).toBe('2027-03-14T16:00:00.000Z');
    expect(iso(P(2027, 11, 7, 12), 'America/New_York')).toBe('2027-11-07T17:00:00.000Z');
  });
  it('handles half and quarter hour zones', () => {
    expect(iso(P(2027, 1, 1, 12), 'Asia/Kathmandu')).toBe('2027-01-01T06:15:00.000Z');
  });
});

const row = (over: Partial<VisitFields> = {}): VisitFields => ({
  arrive_at: '2027-03-01T04:00:17.000Z', leave_at: null, traveler_id: null, title: null, place_label: null, place_tz: null, travel_note: null, status: 'thinking', ...over,
});

describe('drafts', () => {
  it('saves a backfilled visit back with the same instant, seconds and all', () => {
    const o = draftFromVisit(row(), 'me', zones);
    expect(o.draft.tz).toBe(SG);
    expect(o.draft.who).toBe('both');
    expect(draftInstants(o.draft, o)).toEqual({ arrive: '2027-03-01T04:00:17.000Z', leave: null });
    expect(isDirty(o.draft, o)).toBe(false);
  });
  it('keeps the second of a repeated hour when untouched', () => {
    const o = draftFromVisit(row({ arrive_at: '2027-10-31T01:30:00.000Z', place_tz: 'Europe/London' }), 'me', zones);
    expect(draftInstants(o.draft, o).arrive).toBe('2027-10-31T01:30:00.000Z');
  });
  it('picks the zone from who travels and keeps the typed wall time', () => {
    expect(zoneFor('partner', zones)).toBe(SG);
    expect(zoneFor('me', zones)).toBe(LIS);
    expect(zoneFor('both', zones, 'Asia/Tokyo')).toBe('Asia/Tokyo');
    const o = draftFromVisit(row({ place_tz: SG, traveler_id: 'them' }), 'me', zones);
    const moved = withTraveler(o.draft, 'me', zones, o);
    expect(moved.tz).toBe(LIS);
    expect(moved.arrive).toEqual(o.draft.arrive);
    expect(draftInstants(moved, o).arrive).toBe(iso(o.draft.arrive!, LIS));
    expect(withTraveler(moved, 'partner', zones, o)).toEqual(o.draft);
  });
  it('leaves out home times that repeat the place time', () => {
    const at = new Date('2027-03-01T04:00:00Z');
    expect(homeTimes(at, SG, 'both', zones).map((h) => h.who)).toEqual(['partner']);
    expect(homeTimes(at, SG, 'partner', { mine: SG, theirs: 'Asia/Kuala_Lumpur' })).toEqual([]);
  });
  it('validates with warm messages, only on what changed', () => {
    const now = new Date('2026-12-23T04:00:00Z');
    const o = newDraft(now, zones);
    const d = { ...o.draft, arrive: P(2026, 12, 25) };
    expect(validateDraft(d, o, now)).toBeNull();
    expect(validateDraft({ ...d, arrive: P(2026, 12, 22) }, o, now)).toMatch(/today or a day still to come/);
    expect(validateDraft({ ...d, arrive: P(2037, 1, 1) }, o, now)).toMatch(/ten years/);
    expect(validateDraft({ ...d, arrive: P(2036, 12, 1) }, o, now)).toBeNull();
    expect(validateDraft({ ...d, leave: d.arrive }, o, now)).toMatch(/after the hello/);
    expect(validateDraft({ ...d, leave: P(2028, 1, 1) }, o, now)).toMatch(/longer than a year/);
    const past = draftFromVisit(row({ arrive_at: '2026-12-01T00:00:00Z' }), 'me', zones);
    expect(validateDraft(past.draft, past, now)).toBeNull();
  });
  it('starts a new visit with no arrival, and the sheets open on sensible days', () => {
    const now = new Date('2026-12-23T04:00:00Z');
    const o = newDraft(now, zones);
    expect(o.draft.arrive).toBeNull();
    expect(isDirty(o.draft, o)).toBe(false);
    expect(draftInstants(o.draft, o)).toEqual({ arrive: null, leave: null });
    expect(validateDraft(o.draft, o, now)).toBe('Pick the day you’ll be together.');
    expect(validateDraft({ ...o.draft, leave: P(2027, 1, 1) }, o, now)).toBe('Pick the day you’ll be together.');
    const moved = withTraveler(o.draft, 'me', zones, o);
    expect(moved.tz).toBe(LIS);
    expect(moved.arrive).toBeNull();
    expect(isDirty(moved, o)).toBe(true);
    expect(defaultArrive(now, SG)).toEqual(P(2026, 12, 24));
    expect(defaultLeave(o.draft, now)).toEqual(P(2026, 12, 31));
    expect(defaultLeave({ ...o.draft, arrive: P(2027, 2, 1, 9) }, now)).toEqual(P(2027, 2, 8, 9));
  });
  it('allows an arrival earlier today (they may have just landed)', () => {
    const now = new Date('2026-12-23T10:00:00Z'); // 18:00 in Singapore
    const o = newDraft(now, zones);
    const d = { ...o.draft, arrive: P(2026, 12, 23, 9) };
    expect(validateDraft(d, o, now)).toBeNull();
    const arrive = new Date(draftInstants(d, o).arrive!);
    expect(tripPhase(now, arrive, null)).toBe('together');
    expect(daysToGo(now, arrive)).toBe(0);
    expect(stayDayLabel(now, arrive, null, SG)).toBe('Day 1');
  });
  it('seeds a new draft from a future date on the couple', () => {
    const now = new Date('2026-12-23T04:00:00Z');
    const o = newDraft(now, zones, { at: new Date('2027-02-01T02:00:00Z'), title: 'Spring' });
    expect(o.draft.title).toBe('Spring');
    expect(draftInstants(o.draft, o).arrive).toBe('2027-02-01T02:00:00.000Z');
  });
});

describe('trip page', () => {
  const arrive = zonedToInstant(P(2026, 12, 24, 18, 40), SG);
  const leave = zonedToInstant(P(2027, 1, 2, 11, 15), SG);
  it('counts the days of a stay', () => {
    expect(stayDayLabel(zonedToInstant(P(2026, 12, 26, 9), SG), arrive, leave, SG)).toBe('Day 3 of 10');
    expect(stayDayLabel(zonedToInstant(P(2026, 12, 26, 9), SG), arrive, null, SG)).toBe('Day 3');
  });
  it('moves from far to ended', () => {
    const at = (ms: number) => new Date(arrive.getTime() + ms);
    expect(tripPhase(at(-20 * 86_400_000), arrive, leave)).toBe('far');
    expect(tripPhase(at(-3 * 86_400_000), arrive, leave)).toBe('week');
    expect(tripPhase(at(-1000), arrive, leave)).toBe('today');
    expect(tripPhase(at(1000), arrive, leave)).toBe('together');
    expect(tripPhase(new Date(leave.getTime() + 1), arrive, leave)).toBe('ended');
  });
});

it('orders ideas: open first, then done, by position then created', () => {
  const i = (id: string, done: boolean, position: number, created_at: string, kind = 'idea') => ({ id, done, position, created_at, kind });
  const items = [i('done', true, 1, '2027-01-01'), i('late', false, 2, '2027-01-03'), i('early', false, 2, '2027-01-02'), i('first', false, 1, '2027-01-04'), i('pack', false, 0, '2027-01-01', 'shared_pack')];
  expect(sortIdeas(items).map((x) => x.id)).toEqual(['first', 'early', 'late', 'done']);
  expect(ideasCount(items)).toBe('4 ideas, 1 done');
  expect(ideasCount([])).toBeNull();
});

it('maps the visit broadcasts to query keys', () => {
  expect(EVENTS).toContain('visit_updated');
  expect(EVENTS).toContain('fund_updated');
  expect(keysFor('visit_updated', 'c1')).toEqual([qk.visit('c1'), qk.fund('c1'), ['my-couple'], qk.map('c1')]);
  expect(keysFor('fund_updated', 'c1')).toEqual([qk.fund('c1')]);
});

it('has copy for the visit errors without stealing longer codes', () => {
  for (const code of ['VISIT_EXISTS', 'LIMIT_REACHED', 'NOT_FOUND', 'INVALID_ARGS', 'RATE_LIMITED']) expect(friendlyError({ message: code })).toBe(ERROR_COPY[code]);
  expect(friendlyError({ message: 'NOT_FOUND' })).toBe('That one is gone now.');
  expect(friendlyError({ message: 'SONG_NOT_FOUND' })).toBe(ERROR_COPY.SONG_NOT_FOUND);
});

it('routes visit and fund pushes to their own page', () => {
  const facts = { now: 0, myId: 'me', proposals: null, letters: null };
  expect(decideTapTarget({ kind: 'visit_planned', couple_id: 'c1' }, facts)).toEqual({ pathname: '/visit' });
  expect(decideTapTarget({ kind: 'fund_milestone', couple_id: 'c1' }, facts)).toEqual({ pathname: '/visit/fund' });
  expect(isTargetAlreadyOnTop({ pathname: '/visit' }, '/visit')).toBe(true);
  expect(isTargetAlreadyOnTop({ pathname: '/visit/fund' }, '/visit/fund')).toBe(true);
  expect(isTargetAlreadyOnTop({ pathname: '/visit' }, '/visit/plan')).toBe(false);
  expect(listenNotificationMatchesCouple({ kind: 'fund_milestone', couple_id: 'old' }, 'current')).toBe(false);
});

it('uses the updated visits notification copy', () => {
  expect(notifyRows('Sam').find((r) => r.key === 'visit')).toEqual({ key: 'visit', label: 'Visits', hint: 'Plans, countdown and visit day.' });
});

describe('landing day follows who travels (QA-P2-214)', () => {
  const at = '2026-12-24T10:40:00+00:00';
  const row = (traveler_id: string | null) => ({ arrive_at: at, traveler_id });

  it('takes the traveller only from the visit being counted down', () => {
    expect(countedTraveler(row('a'), new Date(at), 'a')).toBe('me');
    expect(countedTraveler(row('b'), new Date(at), 'a')).toBe('partner');
    expect(countedTraveler(row(null), new Date(at), 'a')).toBe('both');
    expect(countedTraveler(row('b'), new Date('2027-01-01T00:00:00Z'), 'a')).toBeNull();
    expect(countedTraveler(null, new Date(at), 'a')).toBeNull();
  });

  it('words', () => {
    expect(landingLine('me', 'Mika', t)).toBe('Today you land.');
    expect(landingLine('partner', 'Mika', t)).toBe('Mika lands today.');
    expect(landingLine('partner', null, t)).toBe('They land today.');
    expect(landingLine('both', 'Mika', t)).toBe('You both land today.');
    expect(landingLine(null, 'Mika', t)).toBe('Today you land.');
  });

  it('flies the plane from the traveller to the other', () => {
    const c = { mine: 'Singapore', theirs: 'Lisbon', myHome: 'Singapore' };
    for (const who of ['me', 'both', null] as const) expect(planeEnds(who, c)).toEqual({ from: 'Singapore', to: 'Lisbon' });
    expect(planeEnds('me', { ...c, destination: 'Porto' })).toEqual({ from: 'Singapore', to: 'Porto' });
    expect(planeEnds('partner', c)).toEqual({ from: 'Lisbon', to: 'Singapore' });
    expect(planeEnds('partner', { ...c, destination: 'Porto' })).toEqual({ from: 'Lisbon', to: 'Porto' });
    expect(planeEnds('partner', { ...c, destination: 'Lisbon' })).toEqual({ from: 'Lisbon', to: 'Singapore' });
    expect(planeEnds('partner', { ...c, mine: 'Lisbon', destination: 'Lisbon' })).toEqual({ from: 'Lisbon', to: 'Singapore' });
  });
});
