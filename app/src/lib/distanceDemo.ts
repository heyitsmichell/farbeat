// One sample list per state, to check the widget drawings on a device. Development builds only.
import { stateAt, type DistanceInput, type Entry } from './distanceLogic';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** `now` = when the samples are on screen. Empty outside development. */
export function distanceDemo(now: number): { name: string; entries: Entry[] }[] {
  if (!__DEV__) return [];
  const base: DistanceInput = {
    now, deviceTz: 'Asia/Singapore', use24: false, unit: 'km', partner: 'Mika', mapOn: true,
    mine: { label: 'Singapore', cityId: 1 }, theirs: { label: 'Lisbon', cityId: 2 }, km: 11886,
    visit: null, lastLeaveAt: null, lastWho: null, planAt: now - HOUR, memory: null,
  };
  type V = NonNullable<DistanceInput['visit']>;
  const visit = (arriveIn: number, over: Partial<V> = {}): V => ({
    id: 'demo', arriveAt: now + arriveIn, leaveAt: now + arriveIn + 9 * DAY, who: 'partner',
    setOff: { me: null, partner: null }, place: 'Singapore', placeTz: 'Asia/Singapore', ...over,
  });
  /** A 16 hour flight with `toGo` of it left. */
  const flying = (toGo: number, who: V['who'] = 'partner', over: Partial<V> = {}): V => {
    const off = now + toGo - 16 * HOUR;
    return visit(toGo, { who, setOff: { me: who === 'partner' ? null : off, partner: who === 'me' ? null : off }, ...over });
  };
  const late = flying(2 * HOUR);
  const list: [string, Partial<DistanceInput>][] = [
    ['1 visit planned', { visit: visit(12 * DAY) }],
    ['2 nothing planned', {}],
    ['3 partner flying', { visit: flying(8 * HOUR) }],
    ['4 you flying', { visit: flying(8 * HOUR, 'me') }],
    ['5 both flying', { visit: flying(8 * HOUR, 'both', { place: 'Rome', placeTz: 'Europe/Rome' }) }],
    ['6 landing soon', { visit: flying(HOUR / 3) }],
    ['6 almost there', { visit: flying(HOUR / 3, 'me') }],
    ['7 late', { visit: late, memory: { visitId: 'demo', arriveAt: late.arriveAt, firstArriveAt: late.arriveAt - HOUR, setOff: late.setOff, hold: null } }],
    ['8 together', { visit: visit(-2 * DAY) }],
    ['9 goodbye', { lastLeaveAt: now - HOUR, lastWho: 'partner' }],
    ['10 home again', { lastLeaveAt: now - 3 * DAY, lastWho: 'partner' }],
    ['11 landing today', { visit: visit(60_000) }],
    ['12 old plan', { visit: flying(8 * HOUR), planAt: now - DAY }],
    ['13 no city of theirs', { theirs: null, km: null }],
    ['13 on the way, no number', { theirs: null, km: null, visit: flying(8 * HOUR) }],
    ['14 no city of yours', { mine: null, km: null }],
    ['15 map off', { mapOn: false, visit: visit(12 * DAY) }],
    ['15 map off, no visit', { mapOn: false }],
    ['17 same city', { theirs: { label: 'Singapore', cityId: 1 }, km: 0 }],
    ['18 very near', { theirs: { label: 'Batam', cityId: 3 }, km: 28 }],
    ['18 under 10 km', { theirs: { label: 'Batam', cityId: 3 }, km: 4 }],
    ['19 long name', { partner: 'Maximilienne J', theirs: { label: 'São José do Rio Preto', cityId: 4 }, visit: visit(12 * DAY) }],
    ['20 miles', { unit: 'mi', visit: visit(12 * DAY) }],
  ];
  // One picture each, due at once and kept.
  return list.map(([name, over]) => ({ name, entries: [stateAt({ ...base, ...over }, now)] }));
}
