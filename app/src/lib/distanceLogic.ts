// The distance widget, worked out ahead of time (docs/CONTRACT-distance-widget, section 2).
// Pure: no React, no storage, no network. `now` and `t` are passed in; the words come from i18n/distance.ts.
// The native widgets hold no logic: they draw the last entry with `at <= now`.
import { daysToGo } from './bedtime';
import { formatClockAt } from './clockFormat';
import { distanceText, MI_PER_KM, unitText, type DistanceUnit } from './distanceUnits';
import { placeFromTz } from './place';
import { addDays, dayDiff, instantToZoned, stayDayLabel, zonedToInstant } from './visitLogic';
import { dayText } from '../components/visit/format';
import type { LookPref } from '../theme/look';
import type { TFn, TKey, TParams } from '../i18n/types';

export type Who = 'me' | 'partner' | 'both';
export type SetOff = { me: number | null; partner: number | null };
export type DistanceInput = {
  now: number; deviceTz: string; use24: boolean; unit: DistanceUnit;
  partner: string | null;
  mapOn: boolean;
  mine: { label: string; cityId: number } | null;
  theirs: { label: string; cityId: number } | null;
  km: number | null;
  /** `place`: the label of the trip, else the visit's place; null falls back to the city of `placeTz`. */
  visit: null | { id: string; arriveAt: number; leaveAt: number | null; who: Who; setOff: SetOff; place: string | null; placeTz: string };
  lastLeaveAt: number | null;
  lastWho: Who | null;
  planAt: number;
  memory: TripMemory | null;
};
export type TripMemory = { visitId: string; arriveAt: number; firstArriveAt: number; setOff: SetOff; hold: number | null };
export type Entry = {
  at: number; state: string;
  /** The complete words. `about`: draw the first word ("about") smaller. */
  big: string; about: boolean;
  l1: string; l2: string;
  wide: string;
  lock: string;
  circ: [string, string] | null;
  inline: string;
  them: number; me: number;
  ring: number | null;
  plane: 'them' | 'me' | 'both' | 'themHome' | 'meHome' | 'bothHome' | null;
  dashed: 'them' | 'me' | 'both' | null;
  heart: boolean; card: 'plain' | 'together';
  names: { them: string | null; me: string | null } | null;
  url: string; say: string; sayLock: string;
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const LIST_DAYS = 35;
/** A very long stay rests here, so a list stays under 300 entries. */
const MAX_DAYS = 180;
const TRIP_ENTRIES = 96;
const STAY_DAYS = 30;
const HOME_AGAIN_DAYS = 14;
const LONG_NAME = 12;
const URL_MAP = 'farbeat://map';
const URL_VISIT = 'farbeat://visit';

// Loaded lazily: i18n reads the language setting from native storage.
const t: TFn = (key: TKey, params?: TParams) => (require('../i18n') as { t: TFn }).t(key, params);

type Visit = NonNullable<DistanceInput['visit']>;
type Plan = { arriveAt: number; setOff: SetOff };
type Person = 'me' | 'partner';

const travellers = (who: Who): Person[] => (who === 'both' ? ['me', 'partner'] : [who]);
/** A set-off that is not before the landing counts as missing. */
const setOffOf = (p: Plan, who: Person): number | null => { const s = p.setOff[who]; return s !== null && s < p.arriveAt ? s : null; };
/** When the first one leaves; null while a traveller's time is missing. */
const firstSetOff = (v: Visit): number | null => {
  const all = travellers(v.who).map((w) => setOffOf(v, w));
  return all.some((s) => s === null) ? null : Math.min(...(all as number[]));
};
/** One person's share of the way still to go; 1 until they leave. */
function ownLeft(p: Plan, who: Person, at: number): number {
  const s = setOffOf(p, who);
  return s === null || at < s ? 1 : Math.min(1, Math.max(0, (p.arriveAt - at) / (p.arriveAt - s)));
}
/** Both travelling: the average. */
function leftAt(p: Plan, who: Who, at: number): number {
  const each = travellers(who).map((w) => ownLeft(p, w, at));
  return each.reduce((a, b) => a + b, 0) / each.length;
}

/** What to keep on the phone about the trip under way; null before setting off and once the visit is over. */
export function nextMemory(input: DistanceInput): TripMemory | null {
  const v = input.visit;
  if (!v) return null;
  const first = firstSetOff(v);
  if (first === null || input.now < first) return null;
  const old = input.memory?.visitId === v.id ? input.memory : null;
  const plan = { arriveAt: v.arriveAt, setOff: { me: v.setOff.me, partner: v.setOff.partner } };
  // QA-P2-264: the landing may still be moved after its time has passed, so the first one is kept until the visit ends.
  // Nothing is held: a passed landing has no number to protect.
  if (input.now >= v.arriveAt) return old && input.now < stayEnd(v) ? { ...old, hold: null, ...plan } : null;
  if (!old) return { visitId: v.id, firstArriveAt: v.arriveAt, hold: null, ...plan };
  // A hold of 0 was saved by mistake (QA-P2-262): it holds nothing.
  const held = old.hold || null;
  if (old.arriveAt === v.arriveAt && old.setOff.me === v.setOff.me && old.setOff.partner === v.setOff.partner) return { ...old, hold: held };
  // The plan changed on the way: keep what was showing, so the number never goes up.
  // Once the old landing has passed, the old trip holds nothing: the new plan gives the number.
  const hold = input.now >= old.arriveAt ? null : Math.min(held ?? 1, leftAt(old, v.who, input.now));
  return { visitId: v.id, firstArriveAt: old.firstArriveAt, hold, ...plan };
}

// ---- days and times

const zoned = (ms: number, tz: string) => instantToZoned(new Date(ms), tz);
/** The phone's calendar day as a local date, which is what daysToGo counts in. */
const phoneDay = (ms: number, tz: string): Date => { const p = zoned(ms, tz); return new Date(p.y, p.m - 1, p.d, 12); };
const midnight = (ms: number, tz: string, days: number): number =>
  zonedToInstant(addDays({ ...zoned(ms, tz), hour: 0, minute: 0 }, days), tz).getTime();

/** The first 8:00 on this phone's clock at least 12 hours after the goodbye. */
function homeAgain(leaveAt: number, tz: string): number {
  const from = leaveAt + 12 * HOUR;
  const morning = { ...zoned(from, tz), hour: 8, minute: 0 };
  const same = zonedToInstant(morning, tz).getTime();
  return same >= from ? same : zonedToInstant(addDays(morning, 1), tz).getTime();
}

const stayEnd = (v: Visit): number => v.leaveAt ?? v.arriveAt + STAY_DAYS * DAY;

/** Where the list stops and the resting picture begins. */
function listEnd(input: DistanceInput): number {
  const end = midnight(input.now, input.deviceTz, LIST_DAYS);
  const v = input.visit;
  if (!v || Math.min(firstSetOff(v) ?? v.arriveAt, v.arriveAt) >= end) return end;
  const carried = v.leaveAt === null ? stayEnd(v) : homeAgain(v.leaveAt, input.deviceTz);
  return Math.max(end, Math.min(carried, midnight(input.now, input.deviceTz, MAX_DAYS)));
}

// ---- the picture

const sentences = (...parts: string[]): string =>
  parts.filter(Boolean).map((p) => `${p[0].toUpperCase()}${p.slice(1)}${/[.!?]$/.test(p) ? '' : '.'}`).join(' ');
const joined = (...parts: string[]): string => parts.filter(Boolean).join(' · ');

function words(input: DistanceInput) {
  const full = input.partner?.trim() || null;
  const long = !!full && [...full].length > LONG_NAME;
  const name = long ? null : full;
  /** The Name form, or the They form when there is no name that fits. */
  const tn = (withName: TKey, they: TKey, params: TParams = {}) => (name ? t(withName, { ...params, name }) : t(they, params));
  return { long, tn };
}

/** A distance on the card and read aloud. A trip (`left` given) is rounded, the rest exact. */
function numberOf(input: DistanceInput, km: number, left: number | null) {
  const { unit } = input;
  const under = km < 10;
  const whole = unit === 'mi' ? km * MI_PER_KM : km;
  let value = Math.round(whole);
  if (left !== null) {
    const part = whole * left;
    value = Math.max(10, part >= 1000 ? Math.round(part / 100) * 100 : Math.round(part / 10) * 10);
    // On a short trip, rounding to tens must not pass the whole distance.
    if (whole < 100) value = Math.min(value, Math.round(whole));
  }
  const text = under || left === null ? distanceText(km, unit) : unitText(value, unit);
  const say = under ? t(unit === 'mi' ? 'distance.underMiSay' : 'distance.underKmSay')
    : t(unit === 'mi' ? 'distance.miles' : 'distance.kilometres', { distance: value.toLocaleString('en') });
  const circ: [string, string] | null = under ? null
    : [value >= 1000 ? `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(value), unit];
  return { text, say, circ, under };
}

/** Fills in the defaults: wide = l1 · l2, lock = l2, inline = big, sayLock = say. */
function make(e: Partial<Entry> & { at: number; state: string }): Entry {
  const big = e.big ?? '';
  const l1 = e.l1 ?? '';
  const l2 = e.l2 ?? '';
  const say = e.say ?? sentences(big, l1, l2);
  return {
    at: e.at, state: e.state, big, about: e.about ?? false, l1, l2,
    wide: e.wide ?? joined(l1, l2), lock: e.lock ?? l2, circ: e.circ ?? null,
    inline: e.inline ?? big,
    them: e.them ?? 0, me: e.me ?? 1, ring: e.ring ?? null, plane: e.plane ?? null, dashed: e.dashed ?? null,
    heart: e.heart ?? false, card: e.card ?? 'plain', names: e.names ?? null,
    url: e.url ?? URL_MAP, say, sayLock: e.sayLock ?? say,
  };
}

const namesOf = (input: DistanceInput) => (input.mapOn ? { them: input.theirs?.label ?? null, me: input.mine?.label ?? null } : null);
const placeOf = (v: Visit): string => v.place || placeFromTz(v.placeTz);

function together(input: DistanceInput, v: Visit, at: number, day: boolean): Entry {
  const place = placeOf(v);
  const l1 = place ? t('distance.inPlace', { place }) : '';
  const l2 = day ? stayDayLabel(new Date(at), new Date(v.arriveAt), v.leaveAt === null ? null : new Date(v.leaveAt), v.placeTz) : '';
  const big = t('distance.together');
  return make({
    at, state: '8', big, l1, l2, them: 0.5, me: 0.5, heart: true, card: 'together',
    say: sentences(place ? t('distance.sayTogether', { place }) : big, l2), sayLock: sentences(big, l2),
  });
}

function goodbye(input: DistanceInput, who: Who, at: number): Entry {
  const { tn } = words(input);
  const l1 = who === 'me' ? t('distance.homeMe') : who === 'both' ? t('distance.homeBoth') : tn('distance.homeName', 'distance.homeThey');
  return make({
    at, state: '9', big: t('distance.goodbye'), l1, wide: joined(l1, t('distance.stillWarmWide')), lock: t('distance.stillWarm'),
    them: who === 'partner' ? 0.5 : who === 'both' ? 0.25 : 0, me: who === 'me' ? 0.5 : who === 'both' ? 0.75 : 1,
    plane: who === 'partner' ? 'themHome' : who === 'me' ? 'meHome' : 'bothHome', names: namesOf(input),
  });
}

/** On the way: states 3 to 7. `gone` = who has set off. */
function trip(input: DistanceInput, v: Visit, mem: TripMemory | null, gone: Person[], at: number): Entry {
  const { tn } = words(input);
  const time = formatClockAt(new Date(v.arriveAt), v.placeTz, input.use24);
  const known = input.mapOn && input.km !== null;
  const hold = mem?.hold ?? 1;
  const left = Math.min(hold, leftAt(v, v.who, at));
  const side = gone.length === 2 ? 'both' : gone[0] === 'me' ? 'me' : 'them';
  // How far along each traveller is; without a number the plane sits in the middle.
  const done = (w: Person) => (!gone.includes(w) ? 0 : known ? 1 - Math.min(hold, ownLeft(v, w, at)) : 0.5);
  const both2 = v.who === 'both';
  let names = known ? namesOf(input) : null;
  if (names && side === 'both') {
    names = { them: names.them && t('distance.fromCity', { city: names.them }), me: names.me && t('distance.fromCity', { city: names.me }) };
  }
  const line: Partial<Entry> = {
    them: v.who === 'me' ? 0 : done('partner') / (both2 ? 2 : 1),
    me: v.who === 'partner' ? 1 : 1 - done('me') / (both2 ? 2 : 1),
    plane: side, ring: known ? 1 - left : null, heart: side === 'both', names,
    url: input.mapOn ? URL_MAP : URL_VISIT,
  };
  const n = known ? numberOf(input, input.km!, left) : null;

  if (at >= v.arriveAt - 30 * MIN) {
    const mine = v.who !== 'partner';
    const big = t(mine ? 'distance.almostThere' : 'distance.almostHere');
    const l1 = mine ? t('distance.stretchMe') : tn('distance.stretchName', 'distance.stretchThey');
    const l2 = t('distance.lands', { time });
    return make({
      at, state: '6', big, l1, l2, ...line,
      circ: n && !n.under ? [t('distance.soon'), time.replace(/ [ap]m$/, '')] : null,
      say: mine ? sentences(big, l1, l2) : tn('distance.saySoonName', 'distance.saySoonThey', { time }),
    });
  }

  const late = !!n && !!mem && v.arriveAt > mem.firstArriveAt + 5 * MIN;
  const about = !!n && !n.under;
  const big = !n ? t('distance.onTheWay') : about ? t('distance.about', { distance: n.text }) : n.text;
  const sayN = !n ? '' : about ? t('distance.sayAbout', { distance: n.say }) : n.say;
  const lands = v.who === 'me' ? t('distance.landsMe', { time }) : both2 ? t('distance.landsBoth', { time })
    : tn('distance.landsName', 'distance.landsThey', { time });

  let state = side === 'both' ? '5' : side === 'me' ? '4' : '3';
  let l1 = lands; let l2 = ''; let wide: string | undefined; let lock: string | undefined;
  let inline: string | undefined; let say: string | undefined; let sayLock: string | undefined;
  if (late) {
    state = '7'; l1 = t('distance.late'); l2 = t('distance.nowLands', { time });
    wide = v.who === 'me' ? t('distance.lateWideMe', { time }) : both2 ? t('distance.lateWideBoth', { time })
      : tn('distance.lateWideName', 'distance.lateWideThey', { time });
  } else if (n && side === 'both') {
    const place = placeOf(v);
    l1 = t('distance.onWayBoth');
    l2 = place ? t('distance.bothPlaceTime', { place, time }) : t('distance.thereBy', { time });
    wide = place ? t('distance.bothWidePlace', { place, time }) : t('distance.bothWide', { time });
    lock = t('distance.thereBy', { time });
    if (about) inline = t('distance.inlineToGo', { distance: n.text });
    say = sentences(sayN, l1, l2);
    sayLock = sentences(sayN, l1, lock);
  } else if (n && side === 'me') {
    l1 = t('distance.onWayMe');
    l2 = t('distance.lands', { time });
    if (about) inline = t('distance.inlineToGo', { distance: n.text });
    // Both travelling: nobody is "on the way to" the other one.
    if (!both2) say = tn('distance.sayFlyingMeName', 'distance.sayFlyingMeThey', { distance: sayN, time });
    else say = sentences(sayN, l1, l2);
  } else if (n) {
    const just = at < setOffOf(v, 'partner')! + 15 * MIN;
    l1 = just ? tn('distance.justLeftName', 'distance.justLeftThey') : tn('distance.onWayName', 'distance.onWayThey');
    l2 = t('distance.lands', { time });
    if (about) inline = tn('distance.inlineAwayName', 'distance.inlineAwayThey', { distance: n.text });
    say = t('distance.sayFlying', { line: l1, distance: sayN, time });
  }
  if (!n) lock = l1;

  // Old plan: the second line says how old.
  const days = dayDiff(zoned(input.planAt, input.deviceTz), zoned(at, input.deviceTz));
  if (at - input.planAt >= 12 * HOUR && days >= 1) {
    const old = t(days >= 2 ? 'distance.olderPlan' : 'distance.yesterdaysPlan');
    wide = joined((wide ?? l1).split(' · ')[0], old);
    l2 = old; lock = old;
    say = n && days === 1 ? t('distance.sayYesterday', { distance: sayN }) : n ? sentences(sayN, old) : sentences(big, l1, old);
    sayLock = say;
  }
  return make({ at, state, big, about, l1, l2, wide, lock, inline, say, sayLock, ...line, circ: n?.circ ?? null });
}

/** Map off: only the days to go. Without a visit, only the two Mochis. */
function mapOff(input: DistanceInput, at: number): Entry {
  const v = input.visit;
  if (!v || at >= v.arriveAt) return make({ at, state: '15', url: URL_VISIT });
  const { tn } = words(input);
  const l1 = v.who === 'me' ? tn('distance.untilMeName', 'distance.untilMeThey')
    : v.who === 'both' ? t('distance.untilBoth') : tn('distance.untilName', 'distance.untilThey');
  return make({
    at, state: '15', big: toGo(input, v, at), l1, l2: dayText(zoned(v.arriveAt, input.deviceTz), new Date(at)),
    lock: l1, url: URL_VISIT,
  });
}

/** "12 days to go", on the day itself "Lands 6:40 pm". */
function toGo(input: DistanceInput, v: Visit, at: number): string {
  const count = daysToGo(phoneDay(at, input.deviceTz), phoneDay(v.arriveAt, input.deviceTz));
  return count > 0 ? t('distance.daysToGo', { count })
    : t('distance.lands', { time: formatClockAt(new Date(v.arriveAt), v.placeTz, input.use24) });
}

/** The exact number between two cities, with its second line: states 1, 2, 10 and 18. */
function apart(input: DistanceInput, state: string, at: number, l2: string): Entry {
  const { long, tn } = words(input);
  const n = numberOf(input, input.km!, null);
  return make({
    at, state, big: n.text, l2, circ: n.circ,
    l1: long ? t('distance.betweenLong') : tn('distance.betweenName', 'distance.betweenThey'),
    wide: long ? joined(t('distance.betweenLongWide'), l2) : undefined,
    inline: state === '1' || state === '2' ? tn('distance.inlineApartName', 'distance.inlineApartThey', { distance: n.text }) : undefined,
    names: namesOf(input),
    say: sentences(tn('distance.sayApartName', 'distance.sayApartThey', { distance: n.say }), l2),
  });
}

function sameCity(input: DistanceInput, at: number): Entry {
  const big = t('distance.sameCity');
  const l1 = t('distance.bothIn', { place: input.mine!.label });
  return make({ at, state: '17', big, l1, lock: '', them: 0.5, me: 0.5, heart: true, card: 'together', say: sentences(big, l1), sayLock: big });
}

/** The last picture of a list: nothing in it can go out of date. */
function resting(input: DistanceInput, at: number): Entry {
  const v = input.visit;
  if (v && at >= v.arriveAt && at < stayEnd(v)) return together(input, v, at, false);
  if (!input.mapOn) return make({ at, state: '15', url: URL_VISIT });
  // No number known: only the two Mochis.
  if (input.km === null || !input.mine || !input.theirs) return make({ at, state: 'rest' });
  if (input.mine.cityId === input.theirs.cityId) return sameCity(input, at);
  return input.km < 50 ? apart(input, '18', at, t('distance.nextDoor')) : apart(input, '2', at, t('distance.twoCities'));
}

/** The order of states: the first that matches wins. */
function picture(input: DistanceInput, mem: TripMemory | null, at: number): Entry {
  const v = input.visit;
  const tz = input.deviceTz;
  if (v && v.arriveAt <= at && at < stayEnd(v)) return together(input, v, at, true);

  // The newest goodbye: the visit not closed yet, or the last one.
  let left: { at: number; who: Who | null } | null = null;
  if (input.lastLeaveAt !== null && input.lastLeaveAt <= at) left = { at: input.lastLeaveAt, who: input.lastWho };
  if (v && v.leaveAt !== null && v.arriveAt <= at && v.leaveAt <= at && (!left || v.leaveAt >= left.at)) left = { at: v.leaveAt, who: v.who };
  if (left?.who && at < homeAgain(left.at, tz)) return goodbye(input, left.who, at);

  const ahead = v && at < v.arriveAt ? v : null;
  if (ahead) {
    const times = travellers(ahead.who).map((w) => setOffOf(ahead, w));
    const gone = travellers(ahead.who).filter((_, i) => times[i] !== null && times[i]! <= at);
    const missing = times.some((s) => s === null);
    if (gone.length && !missing) return trip(input, ahead, mem, gone, at);
    if (missing && dayDiff(zoned(at, tz), zoned(ahead.arriveAt, tz)) === 0) {
      const { tn } = words(input);
      const time = formatClockAt(new Date(ahead.arriveAt), ahead.placeTz, input.use24);
      const l1 = ahead.who === 'me' ? t('distance.todayMe', { time }) : ahead.who === 'both' ? t('distance.todayBoth', { time })
        : tn('distance.todayName', 'distance.todayThey', { time });
      const wide = ahead.who === 'me' ? t('distance.addOffMe', { time }) : ahead.who === 'both' ? t('distance.addOffBoth', { time })
        : tn('distance.addOffName', 'distance.addOffThey', { time });
      return make({ at, state: '11', big: t('distance.landingToday'), l1, wide, lock: l1, names: namesOf(input), url: 'farbeat://visit/plan' });
    }
  }

  if (!input.mapOn) return mapOff(input, at);
  const { tn } = words(input);
  if (!input.mine) {
    const l1 = t('distance.lineStarts');
    return make({
      at, state: '14', big: t('distance.chooseCity'), l1, lock: l1, wide: t('distance.lineStartsWide'),
      dashed: input.theirs ? 'me' : 'both', names: namesOf(input), url: 'farbeat://map/choose',
    });
  }
  if (!input.theirs) {
    const big = t('distance.oneCity');
    const l1 = tn('distance.joinName', 'distance.joinThey');
    const wide = tn('distance.joinWideName', 'distance.joinWideThey');
    return make({ at, state: '13', big, l1, lock: l1, wide, dashed: 'them', names: namesOf(input), say: sentences(big, wide) });
  }
  if (input.mine.cityId === input.theirs.cityId) return sameCity(input, at);
  if (input.km === null) return make({ at, state: 'rest' });
  if (input.km < 50) return apart(input, '18', at, ahead ? toGo(input, ahead, at) : t('distance.nextDoor'));
  if (ahead) return apart(input, '1', at, toGo(input, ahead, at));
  if (left && at < left.at + HOME_AGAIN_DAYS * DAY) return apart(input, '10', at, t('distance.planNext'));
  return apart(input, '2', at, t('distance.twoCities'));
}

/** The picture due at `at`. From the end of the list on, the resting one. */
export function stateAt(input: DistanceInput, at: number): Entry {
  return at >= listEnd(input) ? resting(input, at) : picture(input, nextMemory(input), at);
}

// ---- the list

/** Every moment before `end` at which the picture can change. */
function moments(input: DistanceInput, end: number): number[] {
  const tz = input.deviceTz;
  const out: number[] = [];
  for (let d = 0, m = midnight(input.now, tz, 0); m < end; m = midnight(input.now, tz, ++d)) out.push(m);
  out.push(input.planAt + 12 * HOUR);
  if (input.lastLeaveAt !== null) out.push(input.lastLeaveAt, homeAgain(input.lastLeaveAt, tz), input.lastLeaveAt + HOME_AGAIN_DAYS * DAY);
  const v = input.visit;
  if (v) {
    out.push(v.arriveAt - 30 * MIN, v.arriveAt, stayEnd(v));
    if (v.leaveAt !== null) out.push(homeAgain(v.leaveAt, tz), v.leaveAt + HOME_AGAIN_DAYS * DAY);
    for (let d = 1, m = midnight(v.arriveAt, v.placeTz, d); m < Math.min(stayEnd(v), end); m = midnight(v.arriveAt, v.placeTz, ++d)) out.push(m);
    for (const w of travellers(v.who)) {
      const s = setOffOf(v, w);
      if (s !== null) out.push(s, ...(w === 'partner' ? [s + 15 * MIN] : []));
    }
    const first = firstSetOff(v);
    if (first !== null) {
      const length = v.arriveAt - first;
      let step = 15 * MIN;
      if (length > DAY) {
        // The other moments of the trip count towards the 96 too.
        const others = new Set(out.filter((m) => m > first && m < v.arriveAt)).size;
        step = Math.ceil(length / (TRIP_ENTRIES - others) / (5 * MIN)) * 5 * MIN;
      }
      for (let m = first; m < v.arriveAt; m += step) out.push(m);
    }
  }
  return [...new Set(out)].filter((m) => m < end).sort((a, b) => a - b);
}

const alike = (a: Entry, b: Entry): boolean => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 });

/** The picture due now and every later one, ending with a resting picture. */
export function buildEntries(input: DistanceInput): Entry[] {
  const end = listEnd(input);
  const all = moments(input, end);
  const due = Math.max(0, all.filter((m) => m <= input.now).length - 1);
  const mem = nextMemory(input);
  const out: Entry[] = [];
  for (const at of [...all.slice(due), end]) {
    const e = at === end ? resting(input, at) : picture(input, mem, at);
    if (!out.length || !alike(out[out.length - 1], e)) out.push(e);
  }
  return out;
}

/** The text handed to setDistance(). */
/** `colours`: the two Mochi body colours (Your Mochi colour, 0072) as #RRGGBB. Native sides that don't read them keep yellow and pink. */
export const distanceJson = (look: LookPref, entries: Entry[], colours?: { me: string; them: string }): string =>
  JSON.stringify(colours ? { v: 1, look, entries, me: colours.me, them: colours.them } : { v: 1, look, entries });
