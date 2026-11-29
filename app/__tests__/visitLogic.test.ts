import { buildVisitISO, cleanTitle, datePartsOf, daysInMonth, shiftDate, stepDateField, validateVisit } from '../src/lib/visitLogic';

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
