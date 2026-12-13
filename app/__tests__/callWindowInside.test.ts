import { isInsideCallWindow } from '../src/lib/callWindow';

const utc = { tz: 'UTC', sleepStart: '23:00', sleepEnd: '07:00' };
const tokyo = { tz: 'Asia/Tokyo', sleepStart: '23:00', sleepEnd: '07:00' };

describe('isInsideCallWindow', () => {
  it('is true when both are awake', () => {
    expect(isInsideCallWindow(new Date('2026-12-14T12:00:00Z'), utc, utc)).toBe(true);
  });
  it('is false when I am asleep', () => {
    expect(isInsideCallWindow(new Date('2026-12-14T03:00:00Z'), utc, utc)).toBe(false);
  });
  it('is false when only my partner is asleep', () => {
    // 15:00 UTC is 00:00 in Tokyo
    expect(isInsideCallWindow(new Date('2026-12-14T15:00:00Z'), utc, tokyo)).toBe(false);
  });
  it('is false for an invalid date', () => {
    expect(isInsideCallWindow(new Date('nope'), utc, utc)).toBe(false);
  });
});
