import { axisLabels, callHeadline, callWindow, clockLabel, NO_OVERLAP, rangeLabel } from '../src/lib/callWindow';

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

import { callNudgeLine as nudgeLine } from '../src/lib/callWindow';
describe('callNudgeLine', () => {
  const w = (start: number, end: number) => ({ mine: [], theirs: [], shared: [], best: { start, end }, nowMin: 0 });
  it('formats a window', () => {
    expect(nudgeLine(w(20 * 60, 22 * 60), false)).toBe('Good time to call: 8 to 10 pm your time');
    expect(nudgeLine(w(11 * 60, 13 * 60), false)).toBe('Good time to call: 11 am to 1 pm your time');
    expect(nudgeLine(w(20 * 60, 22 * 60), true)).toBe('Good time to call: 20:00 to 22:00 your time');
  });
  it('is null without a window', () => { expect(nudgeLine({ mine: [], theirs: [], shared: [], best: null, nowMin: 0 }, false)).toBeNull(); });
});
