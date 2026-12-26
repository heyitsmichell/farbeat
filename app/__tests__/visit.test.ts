jest.mock('../src/lib/mmkv', () => ({ prefs: { getString: jest.fn(), set: jest.fn(), getBool: jest.fn(), remove: jest.fn() }, storage: {} }));
jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));
import { keysFor, EVENTS, qk } from '../src/sync/realtime';
import { ERROR_COPY, friendlyError } from '../src/lib/errors';
import { daysToGo } from '../src/lib/bedtime';
import { notifyRows } from '../src/lib/prefsLogic';
import { decideTapTarget, isTargetAlreadyOnTop, listenNotificationMatchesCouple } from '../src/lib/notificationsLogic';
import {
  defaultArrive, defaultLeave, draftFromVisit, draftInstants, keepPast, homeTimes, ideasCount, instantToZoned, isDirty, newDraft, nightsBetween, sortIdeas, stayDayLabel,
  countedTraveler, landingLine, planeEnds, tripPhase, validateDraft, withTraveler, zoneFor, zonedToInstant, type VisitFields, type VisitParts,
  departsToSend, moveArrive, pickSetOff, setOffError, setOffStart, travellers,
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
  it('keeps an arrival that has already happened at its moment when the zone changes (QA-P2-288)', () => {
    const now = new Date('2026-12-26T09:50:00Z');
    const MAD = 'Europe/Madrid';
    const saved = row({ arrive_at: '2026-12-25T06:58:00+00:00', leave_at: '2026-12-28T18:00:00+00:00', place_tz: LIS, traveler_id: null });
    const o = draftFromVisit(saved, 'me', zones);
    const d = keepPast(o.draft, { ...o.draft, tz: MAD, bothTz: MAD }, o, now);
    expect(d.arrive).toEqual(P(2026, 12, 25, 7, 58));
    expect(draftInstants(d, o).arrive).toBe(saved.arrive_at);
    expect(d.leave).toEqual(o.draft.leave); // still to come: the same time on the clock there
    expect(validateDraft(d, o, now)).toBeNull();
    expect(keepPast(d, { ...d, tz: LIS, bothTz: LIS }, o, now)).toEqual(o.draft); // and back
    const early = new Date('2026-12-24T09:00:00Z'); // not there yet: the clock time stays
    expect(keepPast(o.draft, { ...o.draft, tz: MAD, bothTz: MAD }, o, early).arrive).toEqual(o.draft.arrive);
    const typed = { ...o.draft, arrive: P(2026, 12, 26, 8, 0) }; // changed by hand: not the saved moment
    expect(keepPast(typed, { ...typed, tz: MAD, bothTz: MAD }, o, now).arrive).toEqual(typed.arrive);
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

describe('setting off', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const arrive = '2026-12-24T10:40:00.000Z'; // 6:40 pm in Singapore
  const off = '2026-12-23T18:40:17.000Z'; // 6:40 pm in Lisbon, with seconds
  const visit = (over: Partial<VisitFields> = {}) => row({ arrive_at: arrive, place_tz: SG, traveler_id: 'them', departs: { them: off }, ...over });

  it('reads the times by user id; none from a server without the field', () => {
    const o = draftFromVisit(visit({ traveler_id: null, departs: { them: off, me: arrive } }), 'me', zones);
    expect(o.draft.setOff).toEqual({ me: arrive, partner: off });
    expect(draftFromVisit(visit({ departs: undefined }), 'me', zones).draft.setOff).toEqual({ me: null, partner: null });
    expect(newDraft(now, zones, { at: new Date(arrive) }).draft.setOff).toEqual({ me: null, partner: null });
  });

  it('sends an untouched time back exactly, also after their zone changed', () => {
    const o = draftFromVisit(visit(), 'me', zones);
    expect(departsToSend(o.draft, o)).toEqual({ me: null, partner: off });
    for (const tz of [LIS, 'America/New_York']) {
      const start = setOffStart(o.draft, o, 'partner', tz, now);
      expect(pickSetOff(o.draft, 'partner', start, tz).setOff.partner).toBe(off);
    }
    expect(pickSetOff(o.draft, 'partner', P(2026, 12, 23, 20), LIS).setOff.partner).toBe('2026-12-23T20:00:00.000Z');
  });

  it('keeps the second of a repeated hour, and the hour after a skipped one', () => {
    for (const at of ['2027-10-31T01:30:00.000Z', '2027-03-28T01:30:00.000Z']) {
      const o = draftFromVisit(visit({ arrive_at: '2027-11-01T00:00:00.000Z', departs: { them: at } }), 'me', zones);
      const start = setOffStart(o.draft, o, 'partner', 'Europe/London', now);
      expect(pickSetOff(o.draft, 'partner', start, 'Europe/London').setOff.partner).toBe(at);
      expect(departsToSend(o.draft, o)!.partner).toBe(at);
    }
  });

  it('opens 12 hours before the arrival, or before the default one, in home time', () => {
    const o = draftFromVisit(visit({ departs: {} }), 'me', zones);
    expect(setOffStart(o.draft, o, 'partner', LIS, now)).toEqual(P(2026, 12, 23, 22, 40));
    const n = newDraft(now, zones); // default arrival: 2 Dec, noon in Singapore
    expect(setOffStart(n.draft, n, 'me', SG, now)).toEqual(P(2026, 12, 2, 0, 0));
  });

  it('moves a set-off that is still ahead with the arrival', () => {
    const past = '2026-11-30T12:00:00.000Z';
    const o = draftFromVisit(visit({ traveler_id: null, departs: { them: off, me: past } }), 'me', zones);
    const moved = moveArrive(o.draft, o, P(2026, 12, 31, 18, 40), now);
    expect(moved.setOff).toEqual({ me: past, partner: '2026-12-30T18:40:17.000Z' });
    expect(moveArrive(moved, o, o.draft.arrive!, now).setOff).toEqual(o.draft.setOff);
    expect(moveArrive(o.draft, o, o.draft.arrive!, now).setOff).toEqual(o.draft.setOff);
  });

  it('moves from the pair it was set with, not from the last pick', () => {
    const o = draftFromVisit(visit(), 'me', zones);
    const first = o.draft.arrive!;
    // two weeks earlier puts the set-off before now; the first date gives the first time back
    const later = new Date('2026-12-15T00:00:00Z');
    const earlier = moveArrive(o.draft, o, P(2026, 12, 10, 18, 40), later);
    expect(earlier.setOff.partner).toBe('2026-12-09T18:40:17.000Z');
    const back = moveArrive(earlier, o, first, later);
    expect(back.setOff.partner).toBe(off);
    expect(isDirty(back, o)).toBe(false);
    const twice = moveArrive(moveArrive(o.draft, o, P(2026, 12, 26, 18, 40), now), o, P(2026, 12, 28, 18, 40), now);
    expect(twice.setOff.partner).toBe('2026-12-27T18:40:17.000Z');
    expect(isDirty(moveArrive(twice, o, first, now), o)).toBe(false);
  });

  it('takes the first arrival picked afterwards as the pair of a set-off chosen before any', () => {
    const n = newDraft(now, zones);
    const early = pickSetOff(n.draft, 'me', P(2026, 12, 23, 20), SG);
    const one = moveArrive(early, n, P(2026, 12, 24), now);
    expect(one.setOff.me).toBe(early.setOff.me);
    expect(moveArrive(one, n, P(2026, 12, 25), now).setOff.me).toBe(iso(P(2026, 12, 24, 20), SG));
  });

  it('is not moved by a changed place zone, also on the next pick', () => {
    const o = draftFromVisit(visit(), 'me', zones);
    expect(moveArrive({ ...o.draft, tz: LIS }, o, o.draft.arrive!, now).setOff.partner).toBe(off);
  });

  it('leaves departs out only when empty and the server has not shown the field', () => {
    const fresh = newDraft(now, zones);
    expect(departsToSend(fresh.draft, fresh)).toBeUndefined();
    const picked = pickSetOff(fresh.draft, 'me', P(2026, 12, 23), SG);
    expect(departsToSend(picked, fresh)).toEqual({ me: iso(P(2026, 12, 23), SG), partner: null });
    const old = draftFromVisit(visit({ departs: undefined }), 'me', zones);
    expect(departsToSend(old.draft, old)).toBeUndefined();
    const known = draftFromVisit(visit(), 'me', zones);
    expect(departsToSend(pickSetOff(known.draft, 'partner', null, LIS), known)).toEqual({ me: null, partner: null });
  });

  it('Keep mine after their change keeps my set-offs', () => {
    const mine = pickSetOff(draftFromVisit(visit({ traveler_id: null }), 'me', zones).draft, 'me', P(2026, 12, 23, 9), SG);
    const theirs = draftFromVisit(visit({ traveler_id: null, departs: { them: '2026-12-23T01:00:00.000Z' } }), 'me', zones);
    // the page keeps the draft and only compares it with the newer visit
    expect(isDirty(mine, theirs)).toBe(true);
    expect(departsToSend(mine, theirs)).toEqual({ me: iso(P(2026, 12, 23, 9), SG), partner: off });
  });

  it('is dirty when only a set-off changed', () => {
    const o = draftFromVisit(visit(), 'me', zones);
    const d = pickSetOff(o.draft, 'partner', P(2026, 12, 23, 9), LIS);
    expect({ ...d, setOff: o.draft.setOff, setOffPair: o.draft.setOffPair }).toEqual(o.draft);
    expect(isDirty(d, o)).toBe(true);
  });

  it('does not move it when who travels changes', () => {
    const o = draftFromVisit(visit(), 'me', zones);
    expect(withTraveler(o.draft, 'me', zones, o).setOff).toEqual(o.draft.setOff);
  });

  it('sends only travellers, keeping both in the draft', () => {
    const o = draftFromVisit(visit(), 'me', zones);
    const d = { ...o.draft, setOff: { me: arrive, partner: off } };
    expect(departsToSend({ ...d, who: 'me' }, o)).toEqual({ me: arrive, partner: null });
    expect(departsToSend({ ...d, who: 'partner' }, o)).toEqual({ me: null, partner: off });
    expect(departsToSend({ ...d, who: 'both' }, o)).toEqual({ me: arrive, partner: off });
    expect(travellers('both')).toEqual(['partner', 'me']);
  });

  it('checks before landing and at most 72 hours, travellers only', () => {
    const o = draftFromVisit(visit({ departs: {} }), 'me', zones);
    const at = (partner: string | null) => setOffError({ ...o.draft, setOff: { me: null, partner } }, o);
    expect(at(null)).toBeNull();
    expect(at('2026-12-24T10:39:00.000Z')).toBeNull();
    expect(at(arrive)).toBe('distance.setOffAfterLanding');
    expect(at('2026-12-21T10:40:00.000Z')).toBeNull();
    expect(at('2026-12-21T10:39:00.000Z')).toBe('distance.setOffTooEarly');
    expect(setOffError({ ...o.draft, setOff: { me: arrive, partner: null } }, o)).toBeNull();
    expect(t('distance.setOffAfterLanding')).toBe('Setting off needs to come before landing.');
  });

  it('a changed or cleared set-off is a change', () => {
    const o = draftFromVisit(visit(), 'me', zones);
    expect(isDirty(o.draft, o)).toBe(false);
    expect(isDirty(pickSetOff(o.draft, 'partner', null, LIS), o)).toBe(true);
    expect(isDirty(pickSetOff(o.draft, 'me', P(2026, 12, 23), SG), o)).toBe(true);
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
    expect(landingLine(null, 'Mika', t)).toBe('Landing today.');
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
