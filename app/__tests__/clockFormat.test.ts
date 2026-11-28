import { formatClockAt, formatClockMinutes, uses24h } from '../src/lib/clockFormat';
import { asleepLine, bedtimeChip } from '../src/lib/bedtime';

describe('formatClockMinutes', () => {
  const cases: [number, string, string][] = [
    [0, '00:00', '12:00 am'],
    [450, '07:30', '7:30 am'],
    [720, '12:00', '12:00 pm'],
    [964, '16:04', '4:04 pm'],
    [1439, '23:59', '11:59 pm'],
  ];
  test.each(cases)('%i', (m, h24, h12) => {
    expect(formatClockMinutes(m, true)).toBe(h24);
    expect(formatClockMinutes(m, false)).toBe(h12);
  });
});

test('uses24h: phone follows the phone, explicit wins', () => {
  expect(uses24h('phone', true)).toBe(true);
  expect(uses24h('phone', false)).toBe(false);
  expect(uses24h('12h', true)).toBe(false);
  expect(uses24h('24h', false)).toBe(true);
});

test('formatClockAt and callers honour use24', () => {
  const d = new Date('2026-11-26T15:39:00Z');
  expect(formatClockAt(d, 'UTC', true)).toBe('15:39');
  expect(formatClockAt(d, 'UTC', false)).toBe('3:39 pm');
  expect(bedtimeChip('07:30:00', false)).toBe('Bedtime · until 7:30 am');
  expect(asleepLine({ now: d, tz: 'UTC', end: '07:30', use24: true })).toBe('15:39, up at 07:30');
});
