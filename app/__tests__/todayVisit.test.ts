// Which Today is shown around a visit, at every border.
import { partnerWeatherFits, placeSky, plannedAhead, todayState, partnerPlace, skyWeatherFits } from '../src/lib/todayVisit';
import type { Visit, VisitData } from '../src/lib/visitApi';

const ARRIVE = '2026-12-24T10:00:00.000Z';
const LEAVE = '2027-01-02T03:15:00.000Z';
const DAY = 86_400_000;

const at = (iso: string, plusMs = 0) => new Date(Date.parse(iso) + plusMs);

const visit = (over: Partial<Visit> = {}): Visit => ({
  id: 'v1', couple_id: 'c1', arrive_at: ARRIVE, leave_at: LEAVE, traveler_id: 'me', title: null,
  place_label: null, place_tz: 'Asia/Singapore', travel_note: null, status: 'booked', created_by: 'me',
  created_at: ARRIVE, updated_at: ARRIVE, finished_at: null, ...over,
});

const data = (over: Partial<VisitData> = {}): VisitData => ({
  visit: null, items: [], days: [], last_visit: null, soft_landing_until: null, ...over,
});

describe('todayState', () => {
  it('is usual while the visit is unknown or the query failed', () => {
    expect(todayState(undefined, at(ARRIVE))).toBe('usual');
    expect(todayState(null, at(ARRIVE))).toBe('usual');
  });

  it('is usual with nothing planned and nothing past', () => {
    expect(todayState(data(), at(ARRIVE))).toBe('usual');
  });

  it('turns together at the arrival and stops at the leave time', () => {
    const d = data({ visit: visit() });
    expect(todayState(d, at(ARRIVE, -1))).toBe('usual');
    expect(todayState(d, at(ARRIVE))).toBe('together');
    expect(todayState(d, at(LEAVE, -1))).toBe('together');
    expect(todayState(d, at(LEAVE))).toBe('landing');
  });

  it('lands for three days after the leave time, even before the server is asked again', () => {
    const d = data({ visit: visit() });
    expect(todayState(d, at(LEAVE, 3 * DAY - 1))).toBe('landing');
    expect(todayState(d, at(LEAVE, 3 * DAY))).toBe('usual');
  });

  it('stays together without a leave time', () => {
    expect(todayState(data({ visit: visit({ leave_at: null }) }), at(ARRIVE, 30 * DAY))).toBe('together');
  });

  it('lands until the server time, then offers the next one', () => {
    const until = at(LEAVE, 3 * DAY).toISOString();
    const d = data({ last_visit: visit({ status: 'done' }), soft_landing_until: until });
    expect(todayState(d, at(until, -1))).toBe('landing');
    expect(todayState(d, at(until))).toBe('next');
  });

  it('keeps the soft landing when the next visit is already planned', () => {
    const next = visit({ id: 'v2', arrive_at: '2027-03-01T00:00:00.000Z', leave_at: null });
    const d = data({ visit: next, last_visit: visit({ status: 'done' }), soft_landing_until: at(LEAVE, 3 * DAY).toISOString() });
    expect(todayState(d, at(LEAVE, DAY))).toBe('landing');
    expect(plannedAhead(d, at(LEAVE, DAY))).toBe(true);
    expect(todayState(d, at(LEAVE, 4 * DAY))).toBe('usual');
  });

  it('counts only a visit that has not started as planned ahead', () => {
    const d = data({ visit: visit() });
    expect(plannedAhead(d, at(ARRIVE, -1))).toBe(true);
    expect(plannedAhead(d, at(ARRIVE))).toBe(false);
    expect(plannedAhead(undefined, at(ARRIVE))).toBe(false);
  });
});

describe('the shared sky', () => {
  it('uses the partner’s weather only when I travel to where they live', () => {
    expect(partnerWeatherFits(visit(), 'me', 'Asia/Singapore')).toBe(true);
    expect(partnerWeatherFits(visit({ place_tz: null }), 'me', 'Asia/Singapore')).toBe(true);
    expect(partnerWeatherFits(visit({ place_tz: 'Asia/Tokyo' }), 'me', 'Asia/Singapore')).toBe(false);
    expect(partnerWeatherFits(visit({ traveler_id: 'them' }), 'me', 'Asia/Singapore')).toBe(false);
    expect(partnerWeatherFits(visit({ traveler_id: null }), 'me', 'Asia/Singapore')).toBe(false);
  });

  it('follows the clock at the place', () => {
    const look = (hourUtc: number) => placeSky(new Date(Date.UTC(2026, 11, 26, hourUtc)), 'UTC');
    expect([4, 5, 6, 7, 19, 20].map(look)).toEqual(['night', 'dawn', 'dawn', 'day', 'day', 'night']);
  });
});

describe('partnerPlace', () => {
  const base = { together: false, destination: 'Toronto', zone: 'Lisbon' };
  it.each([
    ['partner travels', 'partner', false, 'Lisbon'],
    ['I travel', 'me', false, 'Toronto'],
    ['both travel', 'both', false, 'Lisbon'],
    ['together', 'partner', true, 'Toronto'],
    ['no visit', null, false, 'Lisbon'],
  ] as const)('%s', (_, traveler, together, city) => {
    expect(partnerPlace({ ...base, traveler, together })).toBe(city);
  });
  it('falls back to the time zone city without a destination', () => {
    expect(partnerPlace({ ...base, traveler: 'me', destination: null })).toBe('Lisbon');
  });
});

describe('skyWeatherFits', () => {
  const base = { visit: visit(), together: true, traveler: 'me' as const, destination: 'Singapore', myId: 'me', partnerTz: 'Asia/Singapore' };
  it.each([
    ['partner visits me', { visit: visit({ traveler_id: 'them' }), traveler: 'partner' as const }, false],
    ['partner visits me, no city saved', { visit: visit({ traveler_id: 'them' }), traveler: 'partner' as const, destination: null }, false],
    ['same time zone, different cities', { visit: visit({ traveler_id: 'them', place_tz: 'Asia/Singapore' }), traveler: 'partner' as const, destination: 'Johor Bahru' }, false],
    ['both travel', { visit: visit({ traveler_id: null }), traveler: 'both' as const }, false],
    ['I visit partner', {}, true],
    ['I visit a place away from their home zone', { visit: visit({ place_tz: 'Asia/Tokyo' }) }, false],
    ['before my visit, their city named', { together: false }, true],
    ['before their visit, their home zone named', { together: false, traveler: 'partner' as const }, true],
    ['no visit, partner at home', { visit: null, together: false, traveler: null }, true],
  ])('%s', (_, over, fits) => {
    expect(skyWeatherFits({ ...base, ...over })).toBe(fits);
  });
});
