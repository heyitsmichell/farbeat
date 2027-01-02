jest.mock('../src/lib/mmkv', () => ({ prefs: { getString: jest.fn(), set: jest.fn(), getBool: jest.fn(), remove: jest.fn() }, storage: {} }));

import { distanceDemo } from '../src/lib/distanceDemo';
import { buildEntries, distanceJson, nextMemory, stateAt, type DistanceInput, type Entry } from '../src/lib/distanceLogic';
import { distanceText, unitFor } from '../src/lib/distanceUnits';

const at = (s: string) => Date.parse(`${s.replace(' ', 'T')}${s.length > 16 ? '' : ':00'}Z`);
const HOUR = 3_600_000;
const SET_OFF = at('2026-12-23 18:40');
const ARRIVE = at('2026-12-24 10:40');
const LEAVE = at('2027-01-02 03:15');

type V = NonNullable<DistanceInput['visit']>;
const visit = (o: Partial<V> = {}): V => ({
  id: 'v1', arriveAt: ARRIVE, leaveAt: LEAVE, who: 'partner', setOff: { me: null, partner: SET_OFF },
  place: null, placeTz: 'Asia/Singapore', ...o,
});
const rome = (partner: number | null = at('2026-12-24 14:40')): V => visit({
  who: 'both', arriveAt: at('2026-12-24 17:40'), setOff: { me: at('2026-12-24 03:40'), partner }, placeTz: 'Europe/Rome',
});
const input = (now: number, o: Partial<DistanceInput> = {}): DistanceInput => ({
  now, deviceTz: 'Asia/Singapore', use24: false, unit: 'km', partner: 'Mika', mapOn: true,
  mine: { label: 'Singapore', cityId: 1 }, theirs: { label: 'Lisbon', cityId: 2 }, km: 11886,
  visit: visit(), lastLeaveAt: null, lastWho: null, planAt: now - HOUR, memory: null, ...o,
});
const see = (s: string | number, o: Partial<DistanceInput> = {}): Entry => {
  const ms = typeof s === 'number' ? s : at(s);
  return stateAt(input(ms, o), ms);
};

describe('the test table', () => {
  it('1: visit planned', () => {
    expect(see('2026-12-12 04:00')).toMatchObject({
      state: '1', big: '11,886 km', about: false, l1: 'between you and Mika', l2: '12 days to go', wide: 'between you and Mika · 12 days to go',
      lock: '12 days to go', inline: '11,886 km to Mika', circ: ['11.9k', 'km'], them: 0, me: 1, url: 'farbeat://map',
      names: { them: 'Lisbon', me: 'Singapore' }, say: 'You and Mika. 11,886 kilometers between you. 12 days to go.',
    });
    expect(see('2026-12-23 04:00').l2).toBe('1 day to go');
  });
  it('2: nothing planned', () => {
    expect(see('2026-12-12 04:00', { visit: null })).toMatchObject({ state: '2', l2: 'Two cities, one line', inline: '11,886 km to Mika' });
  });
  it.each([
    ['2026-12-23 18:40', '11,900 km', 'Mika just left', 0],
    ['2026-12-23 22:40', '8,900 km', 'Mika’s on the way', 0.25],
    ['2026-12-24 02:40', '5,900 km', 'Mika’s on the way', 0.5],
    ['2026-12-24 09:40', '740 km', 'Mika’s on the way', 0.9375],
  ])('3: partner flying at %s', (when, number, l1, them) => {
    expect(see(when)).toMatchObject({
      state: '3', big: `about ${number}`, about: true, l1, l2: 'Lands 6:40 pm', them, me: 1, plane: 'them', ring: them,
      inline: `Mika, about ${number} away`,
    });
  });
  it('3: read aloud', () => {
    expect(see('2026-12-24 02:40').say).toBe('Mika’s on the way. About 5,900 kilometers left, worked out from the flight times. Lands at 6:40 pm.');
  });
  it('3: one second before setting off', () => {
    expect(see(SET_OFF - 1000)).toMatchObject({ state: '1', l2: 'Lands 6:40 pm' });
  });
  it('4: you are flying', () => {
    expect(see('2026-12-24 02:40', { visit: visit({ who: 'me', setOff: { me: SET_OFF, partner: null } }) })).toMatchObject({
      state: '4', big: 'about 5,900 km', l1: 'You’re on your way', them: 0, me: 0.5, plane: 'me', inline: 'About 5,900 km to go',
      say: 'You’re on your way to Mika. About 5,900 kilometers left. You land at 6:40 pm.',
    });
  });
  it('5: both to Rome', () => {
    expect(see('2026-12-24 15:55', { visit: rome() })).toMatchObject({
      state: '5', big: 'about 4,200 km', l1: 'Both on the way', l2: 'Rome, 6:40 pm', wide: 'Both on the way to Rome · there by 6:40 pm',
      lock: 'There by 6:40 pm', names: { them: 'From Lisbon', me: 'From Singapore' }, plane: 'both', inline: 'About 4,200 km to go',
    });
  });
  it('5: only you have left, number already falling', () => {
    expect(see('2026-12-24 05:40', { visit: rome() })).toMatchObject({ l1: 'You’re on your way', big: 'about 11,000 km' });
  });
  it('5: a time missing', () => {
    expect(see('2026-12-24 05:40', { visit: rome(null) })).toMatchObject({ state: '1', l2: '1 day to go' });
  });
  it('11: both, a time missing', () => {
    expect(see('2026-12-24 16:30', { visit: rome(null) })).toMatchObject({
      state: '11', big: 'Landing today', l1: 'Both of you, 6:40 pm', circ: null, url: 'farbeat://visit/plan',
    });
  });
  it('6: landing soon', () => {
    expect(see('2026-12-24 10:10')).toMatchObject({ state: '6', big: 'Almost here', l1: 'Mika’s last stretch', l2: 'Lands 6:40 pm', circ: ['Soon', '6:40'], about: false });
    expect(see('2026-12-24 10:09:59')).toMatchObject({ state: '3', about: true });
  });
  it('7: the landing moved later', () => {
    const seen = nextMemory(input(at('2026-12-24 09:40')));
    const now = input(at('2026-12-24 09:40'), { visit: visit({ arriveAt: at('2026-12-24 11:55') }), memory: seen });
    expect(stateAt(now, now.now)).toMatchObject({
      state: '7', big: 'about 740 km', about: true, l1: 'A little late', l2: 'Now lands 7:55 pm', wide: 'Mika’s running a little late · now lands 7:55 pm',
    });
    expect(stateAt(now, at('2026-12-24 10:30')).big).toBe('about 740 km');
    const kept = nextMemory(now);
    expect(kept).toMatchObject({ firstArriveAt: ARRIVE, hold: 0.0625 });
    expect(nextMemory({ ...now, memory: kept })).toEqual(kept);
    const numbers = buildEntries(now).filter((e) => e.about).map((e) => Number(e.big.replace(/\D/g, '')));
    expect(numbers.every((n) => n <= 740)).toBe(true);
    expect([...numbers].sort((a, b) => b - a)).toEqual(numbers);
  });
  it('memory is dropped before setting off, once the visit is over and for another visit', () => {
    const seen = nextMemory(input(at('2026-12-24 09:40')));
    expect(nextMemory(input(SET_OFF - 1, { memory: seen }))).toBeNull();
    expect(nextMemory(input(LEAVE, { memory: seen }))).toBeNull();
    expect(nextMemory(input(ARRIVE, { memory: seen, visit: visit({ id: 'v2' }) }))).toBeNull();
    expect(nextMemory(input(ARRIVE))).toBeNull(); // first opened after landing: nothing to remember
    expect(nextMemory(input(at('2026-12-24 09:40'), { memory: seen, visit: visit({ id: 'v2' }) }))).toMatchObject({ visitId: 'v2', hold: null });
  });
  it('8: together', () => {
    expect(see(ARRIVE)).toMatchObject({ state: '8', big: 'Together now', l1: 'in Singapore', l2: 'Day 1 of 10', heart: true, card: 'together', names: null, circ: null });
    expect(see('2026-12-26 04:00')).toMatchObject({ l2: 'Day 3 of 10', say: 'Together now, in Singapore. Day 3 of 10.' });
  });
  it('9: goodbye until 8:00', () => {
    expect(see(LEAVE)).toMatchObject({
      state: '9', big: 'Goodbye for now', l1: 'Mika’s on the way home', l2: '', wide: 'Mika’s on the way home · still warm from your visit',
      lock: 'Still warm from your visit', them: 0.5, plane: 'themHome', circ: null,
    });
    expect(see(at('2027-01-03 00:00') - 1).state).toBe('9');
    expect(see('2027-01-03 00:00', { visit: null, lastLeaveAt: LEAVE, lastWho: 'partner' }).state).toBe('10');
  });
  it('10: home again, then nothing planned', () => {
    const o = { visit: null, lastLeaveAt: LEAVE, lastWho: 'partner' as const };
    expect(see('2027-01-03 00:00', o)).toMatchObject({ state: '10', l2: 'Plan the next hello' });
    expect(see('2027-01-17 00:00', o).state).toBe('2');
  });
  it('11: no set-off time', () => {
    expect(see('2026-12-23 16:00', { visit: visit({ setOff: { me: null, partner: null } }) })).toMatchObject({
      state: '11', big: 'Landing today', l1: 'Mika, 6:40 pm', l2: '', lock: 'Mika, 6:40 pm', wide: 'Mika lands 6:40 pm · add when they set off',
    });
  });
  it('12: an old plan', () => {
    expect(see('2026-12-24 02:40', { planAt: at('2026-12-23 04:00') })).toMatchObject({
      l2: 'From yesterday’s plan', lock: 'From yesterday’s plan', wide: 'Mika’s on the way · From yesterday’s plan',
      say: 'About 5,900 kilometers left, going by yesterday’s plan.',
    });
    expect(see('2026-12-24 02:40', { planAt: at('2026-12-22 04:00') }).l2).toBe('From an older plan');
  });
  it('13 and 14: missing cities', () => {
    const o = { visit: null, km: null };
    expect(see('2026-12-12 04:00', { ...o, theirs: null })).toMatchObject({ state: '13', big: 'One city so far', lock: 'Mika’s can join any time', dashed: 'them', circ: null });
    expect(see('2026-12-12 04:00', { ...o, mine: null })).toMatchObject({ state: '14', dashed: 'me', url: 'farbeat://map/choose' });
    expect(see('2026-12-12 04:00', { ...o, mine: null, theirs: null })).toMatchObject({ state: '14', dashed: 'both' });
  });
  it('13 and a trip: on the way, no number', () => {
    expect(see('2026-12-24 02:40', { theirs: null, km: null })).toMatchObject({
      big: 'On the way', about: false, l1: 'Mika lands 6:40 pm', lock: 'Mika lands 6:40 pm', circ: null, ring: null, them: 0.5, plane: 'them',
    });
  });
  it('15: map off', () => {
    const o = { mapOn: false };
    expect(see('2026-12-12 04:00', o)).toMatchObject({
      state: '15', big: '12 days to go', l1: 'until Mika’s here', l2: 'Thu, Dec 24', lock: 'until Mika’s here', url: 'farbeat://visit', names: null, circ: null,
    });
    expect(see('2026-12-12 04:00', { ...o, visit: null })).toMatchObject({ big: '', l1: '', l2: '', wide: '', lock: '', inline: '', say: '' });
    expect(see('2026-12-24 02:40', o)).toMatchObject({ big: 'On the way', l1: 'Mika lands 6:40 pm', url: 'farbeat://visit' });
  });
  it('17 and 18', () => {
    const d = '2026-12-12 04:00';
    expect(see(d, { theirs: { label: 'Singapore', cityId: 1 }, km: 0, visit: null })).toMatchObject({
      state: '17', big: 'Same city. Nice.', l1: 'Both in Singapore', lock: '', sayLock: 'Same city. Nice.', card: 'together',
    });
    expect(see(d, { km: 28, visit: null })).toMatchObject({ state: '18', big: '28 km', l2: 'Nearly next door', circ: ['28', 'km'] });
    expect(see(d, { km: 28 }).l2).toBe('12 days to go');
    expect(see(d, { km: 4 })).toMatchObject({ big: 'Under 10 km', circ: null });
    expect(see(d, { km: 4, unit: 'mi' }).big).toBe('Under 6 mi');
    expect(see('2026-12-24 02:40', { km: 4 })).toMatchObject({ big: 'Under 10 km', about: false, circ: null });
  });
  it('19: a long name', () => {
    expect(see('2026-12-12 04:00', { partner: 'Maximilienne J' })).toMatchObject({ l1: 'between you two', wide: 'between the two of you · 12 days to go', inline: '11,886 km to them' });
    expect(see('2026-12-24 02:40', { partner: 'Maximilienne J' }).l1).toBe('They’re on the way');
    expect(see('2026-12-12 04:00', { partner: 'Maximiliann' }).l1).toBe('between you and Maximiliann');
  });
  it('20: miles', () => {
    expect(see('2026-12-12 04:00', { unit: 'mi' })).toMatchObject({ big: '7,386 mi', circ: ['7.4k', 'mi'] });
    expect(see('2026-12-24 02:40', { unit: 'mi' })).toMatchObject({ big: 'about 3,700 mi', say: expect.stringContaining('About 3,700 miles') });
  });
  it.each(['Europe/Lisbon', 'America/Los_Angeles'])('zones: phone in %s', (deviceTz) => {
    expect(see('2026-12-24 02:40', { deviceTz }).l2).toBe('Lands 6:40 pm');
    // 12 Dec 04:00Z is still 11 Dec in Los Angeles.
    expect(see('2026-12-12 04:00', { deviceTz }).l2).toBe(deviceTz === 'Europe/Lisbon' ? '12 days to go' : '13 days to go');
  });
  it('clock change: one picture per midnight', () => {
    const list = buildEntries(input(at('2027-03-20 12:00'), {
      deviceTz: 'Europe/Lisbon', visit: visit({ arriveAt: at('2027-04-10 10:00'), leaveAt: null, setOff: { me: null, partner: null } }),
    }));
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const nights = list.map((e) => clock.format(e.at)).filter((s) => s.endsWith('00:00') && /\/03/.test(s));
    expect(nights).toEqual(Array.from({ length: 12 }, (_, n) => `${20 + n}/03, 00:00`));
  });
});

const CASES: [string, DistanceInput][] = [
  ['countdown', input(at('2026-12-12 04:00'))],
  ['trip', input(at('2026-12-24 02:40'))],
  ['you fly', input(at('2026-12-23 12:00'), { visit: visit({ who: 'me', setOff: { me: SET_OFF, partner: null } }) })],
  ['both', input(at('2026-12-24 01:00'), { visit: rome() })],
  ['both, one time', input(at('2026-12-24 01:00'), { visit: rome(null) })],
  ['old plan', input(at('2026-12-24 02:40'), { planAt: at('2026-12-22 04:00') })],
  ['stay', input(at('2026-12-26 04:00'))],
  ['goodbye', input(LEAVE, { visit: null, lastLeaveAt: LEAVE, lastWho: 'both' })],
  ['nothing', input(at('2026-12-12 04:00'), { visit: null })],
  ['same city', input(at('2026-12-12 04:00'), { theirs: { label: 'Singapore', cityId: 1 }, km: 0 })],
  ['near', input(at('2026-12-12 04:00'), { km: 4 })],
  ['no theirs', input(at('2026-12-12 04:00'), { theirs: null, km: null })],
  ['no mine', input(at('2026-12-12 04:00'), { mine: null, km: null })],
  ['map off', input(at('2026-12-12 04:00'), { mapOn: false })],
];

const aboutMatches = (e: Entry) => expect([e.state, e.big, e.about]).toEqual([e.state, e.big, e.big.startsWith('about ')]);

describe.each(CASES)('list: %s', (_, i) => {
  const list = buildEntries(i);
  it('rises, never repeats, stays short and is stable', () => {
    expect(list.length).toBeGreaterThan(0);
    expect(list.length).toBeLessThanOrEqual(300);
    expect(list[0].at).toBeLessThanOrEqual(i.now);
    list.slice(1).forEach((e, n) => {
      expect(e.at).toBeGreaterThan(list[n].at);
      expect({ ...e, at: 0 }).not.toEqual({ ...list[n], at: 0 });
    });
    expect(distanceJson('system', buildEntries(i))).toBe(distanceJson('system', list));
  });
  it('each entry is stateAt of its time', () => {
    for (const e of list) expect(stateAt(i, e.at)).toEqual(e);
  });
  it('marks "about" exactly when the words start with it', () => { list.forEach(aboutMatches); });
  it('never names a city on a lock screen', () => {
    for (const e of list) {
      for (const text of [e.lock, e.inline, e.sayLock]) expect(text).not.toMatch(/Singapore|Lisbon|Rome/);
      // StandBy drops l1 and l2 only when say and sayLock differ, so a city there must make them differ.
      if (/Singapore|Lisbon|Rome/.test(e.big + e.l1 + e.l2)) expect(e.say).not.toBe(e.sayLock);
    }
  });
  it('ends on a picture that cannot go wrong', () => {
    const last = list[list.length - 1];
    expect(last.plane).toBeNull();
    expect(`${last.l1} ${last.l2}`).not.toMatch(/days? to go|Lands|Day \d|Plan the next/);
  });
});

describe('the states that name a place', () => {
  // The widget tells from say !== sayLock that StandBy must use the city-free words.
  it.each([
    ['5', 'Rome', see('2026-12-24 15:55', { visit: { ...rome(), place: 'Rome' } })],
    ['8', 'Kyoto', see(ARRIVE, { visit: visit({ place: 'Kyoto' }) })],
    ['17', 'Singapore', see('2026-12-12 04:00', { theirs: { label: 'Singapore', cityId: 1 }, km: 0, visit: null })],
  ])('state %s keeps %s off the lock texts', (state, place, e) => {
    expect(e.state).toBe(state);
    expect(e.say).toContain(place);
    for (const text of [e.lock, e.sayLock]) expect(text).not.toContain(place);
    expect(e.say).not.toBe(e.sayLock);
  });

  it('an older plan has no city on the small card, so the same words will do', () => {
    const e = see('2026-12-24 15:55', { visit: { ...rome(), place: 'Rome' }, planAt: at('2026-12-22 04:00') });
    expect(e.state).toBe('5');
    for (const text of [e.l1, e.l2, e.lock, e.sayLock]) expect(text).not.toContain('Rome');
  });
});

describe('a short trip never shows more than the whole distance', () => {
  it.each(['km', 'mi'] as const)('%s', (unit) => {
    for (const km of [12, 16, 45, 94, 99]) {
      const whole = Math.round(unit === 'mi' ? km * 0.621371 : km);
      const shown = [SET_OFF, (SET_OFF + ARRIVE) / 2, ARRIVE - 31 * 60_000].map((ms) => {
        const e = see(ms, { km, unit });
        expect([e.state, e.big.startsWith('about ')]).toEqual(['3', true]);
        return Number(e.big.replace(/\D/g, ''));
      });
      expect(shown.every((n) => n <= whole)).toBe(true);
      expect([...shown].sort((a, b) => b - a)).toEqual(shown);
    }
  });
  it('keeps the approved rounding on a long one', () => {
    expect(see(SET_OFF).big).toBe('about 11,900 km');
  });
});

describe('also', () => {
  it('24-hour clock', () => {
    expect(see('2026-12-24 02:40', { use24: true }).l2).toBe('Lands 18:40');
    expect(see('2026-12-24 10:10', { use24: true }).circ).toEqual(['Soon', '18:40']);
  });
  it('no name', () => {
    const o = { partner: null };
    expect(see('2026-12-12 04:00', o)).toMatchObject({ l1: 'between you and them', inline: '11,886 km to them' });
    expect(see('2026-12-24 02:40', o).l1).toBe('They’re on the way');
    expect(see(LEAVE, o).l1).toBe('They’re on the way home');
  });
  it('no leave time', () => {
    const v = visit({ leaveAt: null });
    expect(see('2026-12-26 04:00', { visit: v }).l2).toBe('Day 3');
    expect(see(ARRIVE + 30 * 24 * HOUR, { visit: v }).state).toBe('2');
    const list = buildEntries(input(at('2026-12-26 04:00'), { visit: v }));
    expect(list[list.length - 1].state).toBe('2');
  });
  it('a trip under 30 minutes is soon at once', () => {
    const off = ARRIVE - 20 * 60_000;
    expect(see(off, { visit: visit({ setOff: { me: null, partner: off } }) }).state).toBe('6');
  });
  it('72 hours: at most 96 pictures', () => {
    const off = ARRIVE - 72 * HOUR;
    const list = buildEntries(input(off, { visit: visit({ setOff: { me: null, partner: off } }) }));
    const trip = list.filter((e) => e.at >= off && e.at < ARRIVE);
    expect(trip.length).toBeLessThanOrEqual(96);
    expect(trip.length).toBeGreaterThan(70);
  });
  it('a year together stays within 300', () => {
    const list = buildEntries(input(ARRIVE, { deviceTz: 'Europe/Lisbon', visit: visit({ leaveAt: ARRIVE + 365 * 24 * HOUR }) }));
    expect(list.length).toBeLessThanOrEqual(300);
    expect(list[list.length - 1]).toMatchObject({ state: '8', l2: '' });
  });
  it('units', () => {
    expect(unitFor('phone', true)).toBe('mi');
    expect(unitFor('km', true)).toBe('km');
    expect(distanceText(11886, 'km')).toBe('11,886 km');
    expect(distanceText(11886, 'mi')).toBe('7,386 mi');
  });
  it('has a demo list for every state', () => {
    const demo = distanceDemo(at('2026-12-12 04:00'));
    expect(demo.map((d) => `${d.name}: ${d.entries[0].state}`)).toEqual(demo.map((d) => {
      const n = d.name.split(' ')[0];
      return `${d.name}: ${n === '12' || d.name.startsWith('13 on') ? '3' : n === '19' || n === '20' ? '1' : n}`;
    }));
    demo.forEach((d) => d.entries.forEach(aboutMatches));
  });
});

describe('a delayed landing (QA-P2-262)', () => {
  const MIN = 60_000;
  const LATER = ARRIVE + 3 * HOUR;
  const delayed = () => visit({ arriveAt: LATER });
  const seen = () => nextMemory(input(at('2026-12-24 09:40')));
  const number = (e: Entry) => Number(e.big.replace(/\D/g, ''));
  const numbers = (i: DistanceInput) => buildEntries(i).filter((e) => e.about).map(number);
  const falling = (n: number[]) => {
    expect(n.length).toBeGreaterThan(1);
    expect([...n].sort((a, b) => b - a)).toEqual(n);
  };

  it.each([0, 1, 30])('moved %i minutes after the old landing passed', (minutes) => {
    const ms = ARRIVE + minutes * MIN;
    const now = input(ms, { visit: delayed(), memory: seen() });
    const fresh = see(ms, { visit: delayed() });
    expect(stateAt(now, ms)).toMatchObject({ state: '7', big: fresh.big, ring: fresh.ring, them: fresh.them, l1: 'A little late', l2: 'Now lands 9:40 pm' });
    const kept = nextMemory(now);
    expect(kept).toMatchObject({ arriveAt: LATER, firstArriveAt: ARRIVE, hold: null });
    expect(nextMemory({ ...now, memory: kept })).toEqual(kept);
    falling(numbers(now));
  });
  it('moved 1 minute before the old landing: still held', () => {
    const ms = ARRIVE - MIN;
    const now = input(ms, { visit: delayed(), memory: seen() });
    expect(stateAt(now, ms)).toMatchObject({ state: '7', big: 'about 10 km' });
    expect(nextMemory(now)!.hold).toBeCloseTo(1 / 960);
  });
  it('both travelling, in miles', () => {
    const before = nextMemory(input(at('2026-12-24 16:00'), { visit: rome() }));
    const ms = at('2026-12-24 17:41');
    const v = { ...rome(), arriveAt: at('2026-12-24 20:40') };
    const now = input(ms, { visit: v, unit: 'mi', memory: before });
    const fresh = see(ms, { visit: v, unit: 'mi' });
    expect(stateAt(now, ms)).toMatchObject({ state: '7', big: fresh.big, l1: 'A little late' });
    expect(number(fresh)).toBeGreaterThan(10);
    expect(nextMemory(now)).toMatchObject({ firstArriveAt: at('2026-12-24 17:40'), hold: null });
    falling(numbers(now));
  });
  it('opened after the landing, moved only later: still a little late (QA-P2-264)', () => {
    const opened = nextMemory(input(ARRIVE + 10 * MIN, { memory: seen() }));
    expect(opened).toMatchObject({ arriveAt: ARRIVE, firstArriveAt: ARRIVE, hold: null });
    const again = nextMemory(input(ARRIVE + 20 * MIN, { memory: opened }));
    const ms = ARRIVE + 30 * MIN;
    const now = input(ms, { visit: delayed(), memory: again });
    expect(stateAt(now, ms)).toMatchObject({ state: '7', big: see(ms, { visit: delayed() }).big, l1: 'A little late' });
    falling(numbers(now));
  });
  it('a stored hold of 0 recovers', () => {
    const ms = ARRIVE + 30 * MIN;
    const stuck = { visitId: 'v1', arriveAt: LATER, firstArriveAt: ARRIVE, setOff: delayed().setOff, hold: 0 };
    const now = input(ms, { visit: delayed(), memory: stuck });
    expect(stateAt(now, ms)).toMatchObject({ state: '7', big: see(ms, { visit: delayed() }).big });
    expect(nextMemory(now)).toEqual({ ...stuck, hold: null });
    // And when the plan changes again.
    const moved = input(ms, { visit: visit({ arriveAt: LATER + HOUR }), memory: stuck });
    expect(nextMemory(moved)!.hold).toBeGreaterThan(0.1);
  });
  it('a second change on the new trip holds the number again', () => {
    const recovered = nextMemory(input(ARRIVE + MIN, { visit: delayed(), memory: seen() }));
    const ms = at('2026-12-24 11:30');
    const shown = see(ms, { visit: delayed(), memory: recovered }).big;
    const now = input(ms, { visit: visit({ arriveAt: LATER + HOUR }), memory: recovered });
    expect(stateAt(now, ms).big).toBe(shown);
    expect(nextMemory(now)).toMatchObject({ firstArriveAt: ARRIVE });
    expect(nextMemory(now)!.hold).toBeCloseTo(130 / 1140);
    falling(numbers(now));
  });
});
