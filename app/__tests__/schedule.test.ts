import { asleepLine, bedtimeActive, bedtimeChip, countdownPhase, daysToGo, partnerAsleep } from '../src/lib/bedtime';
import { resolveLook } from '../src/theme/look';
import { BREATH_MS, breathFill, breathPhase, breathWord, clockIn, dimMinutesLeft, dimOpacity, swapsLeft, weekLabel } from '../src/lib/sleepTogether';
import { axisLabels, callHeadline, callWindow, clockLabel, NO_OVERLAP, rangeLabel, callNudgeLine as nudgeLine } from '../src/lib/callWindow';
import { buildVisitISO, cleanTitle, datePartsOf, daysInMonth, shiftDate, stepDateField, validateVisit } from '../src/lib/visitLogic';

{ // bedtime
const SG = 'Asia/Singapore'; // UTC+8
const at = (iso: string) => new Date(iso);

describe('bedtimeActive', () => {
  const base = { tz: SG, start: '23:30', end: '07:30', pref: true };
  test('inside the window (wraps midnight)', () => {
    expect(bedtimeActive({ ...base, now: at('2026-11-26T16:00:00Z') })).toBe(true); // 00:00 SG
    expect(bedtimeActive({ ...base, now: at('2026-11-26T22:45:00Z') })).toBe(true); // 06:45 SG
  });
  test('outside the window', () => {
    expect(bedtimeActive({ ...base, now: at('2026-11-26T04:00:00Z') })).toBe(false); // 12:00 SG
    expect(bedtimeActive({ ...base, now: at('2026-11-26T23:30:00Z') })).toBe(false); // 07:30 SG, end exclusive
  });
  test('pref off or missing hours', () => {
    expect(bedtimeActive({ ...base, pref: false, now: at('2026-11-26T16:00:00Z') })).toBe(false);
    expect(bedtimeActive({ ...base, start: null, now: at('2026-11-26T16:00:00Z') })).toBe(false);
  });
  test('chip text', () => expect(bedtimeChip('07:30:00')).toBe('Bedtime · until 07:30'));
});

describe('partner asleep', () => {
  test('by vibe or by window', () => {
    const now = at('2026-11-26T01:12:00Z'); // 01:12 Lisbon (UTC+0 in winter)
    expect(partnerAsleep({ vibe: 'sleeping', now, tz: 'Europe/Lisbon' })).toBe(true);
    expect(partnerAsleep({ vibe: 'busy', now, tz: 'Europe/Lisbon', start: '23:30', end: '07:30' })).toBe(true);
    expect(partnerAsleep({ vibe: 'busy', now: at('2026-11-26T12:00:00Z'), tz: 'Europe/Lisbon', start: '23:30', end: '07:30' })).toBe(false);
  });
  test('line', () => expect(asleepLine({ now: at('2026-11-26T01:12:00Z'), tz: 'Europe/Lisbon', end: '07:30' })).toBe('1:12 am, up at 7:30 am'));
  test('no wake time is never guessed', () => expect(asleepLine({ now: at('2026-11-26T01:12:00Z'), tz: 'Europe/Lisbon', end: null })).toBe('1:12 am'));
});

describe('countdownPhase', () => {
  const visit = new Date(2026, 11, 20, 18, 0); // local Dec 20
  test('far / week / today / past / none', () => {
    expect(countdownPhase(new Date(2026, 11, 1, 9), visit)).toBe('far');
    expect(countdownPhase(new Date(2026, 11, 13, 9), visit)).toBe('far'); // 7 days
    expect(countdownPhase(new Date(2026, 11, 14, 9), visit)).toBe('week'); // 6 days
    expect(countdownPhase(new Date(2026, 11, 20, 9), visit)).toBe('today');
    expect(countdownPhase(new Date(2026, 11, 20, 23, 59), visit)).toBe('today');
    expect(countdownPhase(new Date(2026, 11, 21, 0, 1), visit)).toBe('past');
    expect(countdownPhase(new Date(2026, 11, 1), null)).toBe('none');
  });
  test('days to go counts calendar days', () => {
    expect(daysToGo(new Date(2026, 11, 14, 9), visit)).toBe(6);
    expect(daysToGo(new Date(2026, 11, 20, 9), visit)).toBe(0);
  });
});
}

describe('resolveLook: pref x system x bedtime', () => {
  test('system follows the OS', () => {
    expect(resolveLook('system', 'light', false)).toBe('light');
    expect(resolveLook('system', 'dark', false)).toBe('dusk');
    expect(resolveLook('system', null, false)).toBe('light');
  });
  test('bedtime turns Light into Dusk (system light or forced light)', () => {
    expect(resolveLook('system', 'light', true)).toBe('dusk');
    expect(resolveLook('light', 'light', true)).toBe('dusk');
    expect(resolveLook('light', 'dark', false)).toBe('light');
  });
  test('forced dark looks win over the OS and bedtime', () => {
    for (const scheme of ['light', 'dark'] as const) for (const bed of [false, true]) {
      expect(resolveLook('dusk', scheme, bed)).toBe('dusk');
      expect(resolveLook('midnight', scheme, bed)).toBe('midnight');
    }
  });
  test('system dark with bedtime stays Dusk', () => expect(resolveLook('system', 'dark', true)).toBe('dusk'));
});

describe('shared breathing', () => {
  test('phase comes only from the clock, so two phones match', () => {
    expect(breathPhase(0)).toBe(0);
    expect(breathPhase(BREATH_MS * 7 + 1000)).toBeCloseTo(0.25);
    expect(breathPhase(1_700_000_001_000)).toBe(breathPhase(1_700_000_001_000 + BREATH_MS * 3));
  });
  test('fill is 0 at the bottom, 1 at the peak, and the word flips at the half', () => {
    expect(breathFill(0)).toBeCloseTo(0);
    expect(breathFill(0.5)).toBeCloseTo(1);
    expect(breathWord(0.2)).toBe('breathe in…');
    expect(breathWord(0.7)).toBe('and out…');
  });
});

describe('dim + labels', () => {
  test('dim fades to 70% over 8 minutes', () => {
    expect(dimOpacity(0)).toBe(0);
    expect(dimOpacity(4 * 60_000)).toBeCloseTo(0.35);
    expect(dimOpacity(60 * 60_000)).toBeCloseTo(0.7);
    expect(dimMinutesLeft(0)).toBe(8);
    expect(dimMinutesLeft(8 * 60_000)).toBe(0);
  });
  test('clockIn and weekLabel', () => {
    expect(clockIn(new Date('2026-11-27T15:48:00Z'), 'Asia/Singapore')).toBe('11:48 pm');
    expect(clockIn(new Date('2026-11-27T15:48:00Z'), 'Europe/Lisbon')).toBe('3:48 pm');
    expect(weekLabel('2026-11-23')).toBe('Week of Nov 23');
  });
  test('swaps left caps at 2', () => { expect(swapsLeft(0)).toBe(2); expect(swapsLeft(2)).toBe(0); expect(swapsLeft(5)).toBe(0); });
});

{ // callWindow
const noon = new Date('2026-11-27T00:05:00Z'); // just after midnight UTC: whole day ahead

describe('callWindow', () => {
  it('overlaps two same-zone windows, cross-midnight sleep', () => {
    const p = { tz: 'UTC', sleepStart: '23:00', sleepEnd: '07:00' };
    const w = callWindow(noon, p, { ...p, sleepStart: '00:00', sleepEnd: '08:00' });
    expect(w.shared).toEqual([{ start: 480, end: 1380 }]);
    expect(callHeadline(w)).toBe('8 am–11 pm');
  });
  it('converts across timezones into my clock', () => {
    // Lisbon (UTC in winter) wakes 07:30; I am 8h behind (Los Angeles, UTC-8) and sleep 23:00-07:00 local.
    const me = { tz: 'America/Los_Angeles', sleepStart: '23:00', sleepEnd: '07:00' };
    const them = { tz: 'Europe/Lisbon', sleepStart: '23:00', sleepEnd: '07:30' };
    const w = callWindow(new Date('2026-11-27T08:05:00Z'), me, them); // 00:05 LA
    // Shared: LA 07:00 (I wake; Lisbon 15:00) to LA 15:00 (Lisbon 23:00)
    expect(w.best).toEqual({ start: 420, end: 900 });
  });
  it('reports no overlap', () => {
    const me = { tz: 'UTC', sleepStart: '20:00', sleepEnd: '08:00' };
    const them = { tz: 'UTC', sleepStart: '08:00', sleepEnd: '20:00' };
    const w = callWindow(noon, me, them);
    expect(w.shared).toEqual([]);
    expect(callHeadline(w)).toBe(NO_OVERLAP);
  });
  it('drops hours already past', () => {
    const p = { tz: 'UTC', sleepStart: '23:00', sleepEnd: '07:00' };
    const w = callWindow(new Date('2026-11-27T22:00:00Z'), p, p);
    expect(w.best).toEqual({ start: 22 * 60, end: 23 * 60 });
  });
  it('falls back to default sleep hours and formats labels', () => {
    const w = callWindow(noon, { tz: 'UTC' }, { tz: 'UTC' });
    expect(rangeLabel(w.best!)).toBe('7 am–11 pm');
    expect(clockLabel(450)).toBe('7:30 am');
    expect(clockLabel(450, true)).toBe('07:30');
    expect(clockLabel(0, true)).toBe('00:00');
    expect(rangeLabel({ start: 930, end: 1440 }, true)).toBe('15:30–00:00');
    expect(callHeadline(w, true)).toMatch(/^\d\d:\d\d–\d\d:\d\d$/);
    expect(axisLabels(true)).toEqual(['00', '06', '12', '18', '24']);
    expect(axisLabels(false)).toEqual(['12 am', '6 am', 'noon', '6 pm', '12 am']);
  });
});

describe('callNudgeLine', () => {
  const w = (start: number, end: number) => ({ mine: [], theirs: [], shared: [], best: { start, end }, nowMin: 0 });
  it('formats a window', () => {
    expect(nudgeLine(w(20 * 60, 22 * 60), false)).toBe('Good time to call: 8 to 10 pm your time');
    expect(nudgeLine(w(11 * 60, 13 * 60), false)).toBe('Good time to call: 11 am to 1 pm your time');
    expect(nudgeLine(w(20 * 60, 22 * 60), true)).toBe('Good time to call: 20:00 to 22:00 your time');
  });
  it('is null without a window', () => { expect(nudgeLine({ mine: [], theirs: [], shared: [], best: null, nowMin: 0 }, false)).toBeNull(); });
});
}

{ // visitLogic
const now = new Date(2026, 10, 29, 15, 0);
const P = (y: number, m: number, d: number) => ({ y, m, d, hour: 12, minute: 0 });

describe('visitLogic', () => {
  it('builds an ISO that round-trips to the local date and time', () => {
    const iso = buildVisitISO({ y: 2027, m: 3, d: 9, hour: 18, minute: 30 });
    const back = new Date(iso);
    expect([back.getFullYear(), back.getMonth() + 1, back.getDate(), back.getHours(), back.getMinutes()]).toEqual([2027, 3, 9, 18, 30]);
    expect(iso).toMatch(/Z$/);
  });
  it('accepts today and rejects yesterday', () => {
    expect(validateVisit(P(2026, 11, 29), now)).toBeNull();
    expect(validateVisit(P(2026, 11, 28), now)).toMatch(/today or a day/);
  });
  it('rejects more than two years out, accepts exactly two', () => {
    expect(validateVisit(P(2028, 11, 29), now)).toBeNull();
    expect(validateVisit(P(2028, 11, 30), now)).toMatch(/two years/);
  });
  it('rejects impossible dates', () => { expect(validateVisit(P(2027, 2, 31), now)).toMatch(/doesn’t exist/); });
  it('trims and caps titles', () => {
    expect(cleanTitle('  Lisbon   trip ')).toBe('Lisbon trip');
    expect(cleanTitle('   ')).toBeNull();
    expect(cleanTitle('x'.repeat(80))).toHaveLength(60);
  });
  it('steps with wrap and clamp', () => {
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(stepDateField({ y: 2026, m: 1, d: 31 }, 'm', 1)).toEqual({ y: 2026, m: 2, d: 28 });
    expect(stepDateField({ y: 2026, m: 12, d: 5 }, 'm', 1)).toEqual({ y: 2027, m: 1, d: 5 });
    expect(stepDateField({ y: 2026, m: 1, d: 5 }, 'm', -1)).toEqual({ y: 2025, m: 12, d: 5 });
    expect(stepDateField({ y: 2026, m: 3, d: 31 }, 'm', -1)).toEqual({ y: 2026, m: 2, d: 28 });
    expect(stepDateField({ y: 2026, m: 4, d: 30 }, 'd', 1)).toEqual({ y: 2026, m: 5, d: 1 });
    expect(stepDateField({ y: 2026, m: 3, d: 1 }, 'd', -1)).toEqual({ y: 2026, m: 2, d: 28 });
    expect(stepDateField({ y: 2026, m: 12, d: 31 }, 'd', 1)).toEqual({ y: 2027, m: 1, d: 1 });
    expect(stepDateField({ y: 2027, m: 1, d: 1 }, 'd', -1)).toEqual({ y: 2026, m: 12, d: 31 });
    expect(stepDateField({ y: 2028, m: 2, d: 29 }, 'y', 1)).toEqual({ y: 2029, m: 2, d: 28 });
    // RT-iOS-02: day 28 plus 12 steps lands in the next month, never back in the same one
    let p = { y: 2026, m: 11, d: 28 };
    for (let i = 0; i < 12; i++) p = stepDateField(p, 'd', 1);
    expect(p).toEqual({ y: 2026, m: 12, d: 10 });
    expect(datePartsOf(now)).toEqual({ y: 2026, m: 11, d: 29 });
  });
});

describe('shiftDate', () => {
  it('adds days across months', () => { expect(shiftDate({ y: 2026, m: 12, d: 28 }, { days: 14 })).toEqual({ y: 2027, m: 1, d: 11 }); });
  it('clamps months', () => { expect(shiftDate({ y: 2026, m: 1, d: 31 }, { months: 1 })).toEqual({ y: 2026, m: 2, d: 28 }); });
});
}
