import { setMeridiem, stepHour, stepMinute, toHHMM, toParts } from '../src/lib/timePicker';

const t = (h: number, m = 0) => h * 60 + m;

describe('timePicker', () => {
  it('toParts 24h and 12h', () => {
    expect(toParts(t(0, 30), true)).toEqual({ hour: 0, minute: 30, meridiem: null });
    expect(toParts(t(0, 30), false)).toEqual({ hour: 12, minute: 30, meridiem: 'am' });
    expect(toParts(t(12), false)).toEqual({ hour: 12, minute: 0, meridiem: 'pm' });
    expect(toParts(t(23, 30), false)).toEqual({ hour: 11, minute: 30, meridiem: 'pm' });
  });
  it('stepMinute uses 5-minute steps and wraps midnight', () => {
    expect(stepMinute(t(23, 55), 1)).toBe(0);
    expect(stepMinute(0, -1)).toBe(t(23, 55));
    expect(stepMinute(t(22, 30), 1)).toBe(t(22, 35));
    expect(stepMinute(t(7, 32), 1)).toBe(t(7, 35));
    expect(stepMinute(t(7, 32), -1)).toBe(t(7, 30));
  });
  it('stepHour 24h wraps', () => {
    expect(stepHour(t(23, 30), 1, true)).toBe(t(0, 30));
    expect(stepHour(t(0, 30), -1, true)).toBe(t(23, 30));
  });
  it('stepHour 12h keeps am/pm and wraps 12 -> 1', () => {
    expect(stepHour(t(11, 15), 1, false)).toBe(t(0, 15));
    expect(stepHour(t(0, 15), 1, false)).toBe(t(1, 15));
    expect(stepHour(t(1, 15), -1, false)).toBe(t(0, 15));
    expect(stepHour(t(12, 0), -1, false)).toBe(t(23, 0));
    expect(stepHour(t(23, 0), 1, false)).toBe(t(12, 0));
  });
  it('setMeridiem edge cases', () => {
    expect(setMeridiem(t(0, 30), 'pm')).toBe(t(12, 30));
    expect(setMeridiem(t(12, 30), 'am')).toBe(t(0, 30));
    expect(setMeridiem(t(7, 30), 'pm')).toBe(t(19, 30));
    expect(setMeridiem(t(19, 30), 'am')).toBe(t(7, 30));
    expect(setMeridiem(t(7, 30), 'am')).toBe(t(7, 30));
  });
  it('toHHMM', () => {
    expect(toHHMM(t(0, 5))).toBe('00:05');
    expect(toHHMM(t(23, 55))).toBe('23:55');
  });
});
