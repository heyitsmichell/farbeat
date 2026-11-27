import { buildWidgetTimeline, countdownDays, formatPartnerTime, inSleepWindowMinutes, isInSleepWindow, type WidgetProps } from '../src/lib/time';

const base: WidgetProps = { partnerName: 'A', vibe: null, vibeLabel: 'x', note: null, partnerTime: '', partnerTzLabel: '', isSleeping: false, countdownDays: null, reunionTitle: null, updatedAtMs: 0, stale: false };

test('partner local time across zones', () => {
  const d = new Date('2026-03-01T12:00:00Z');
  expect(formatPartnerTime(d, 'Asia/Tokyo')).toBe('21:00');
  expect(formatPartnerTime(d, 'America/New_York')).toBe('07:00');
});
test('sleep window wraps midnight', () => {
  expect(inSleepWindowMinutes(23 * 60 + 30, 23 * 60, 7 * 60)).toBe(true);
  expect(inSleepWindowMinutes(3 * 60, 23 * 60, 7 * 60)).toBe(true);
  expect(inSleepWindowMinutes(7 * 60, 23 * 60, 7 * 60)).toBe(false);
  expect(inSleepWindowMinutes(12 * 60, 23 * 60, 7 * 60)).toBe(false);
  expect(inSleepWindowMinutes(13 * 60, 12 * 60, 14 * 60)).toBe(true); // non-wrapping
  expect(inSleepWindowMinutes(1, 5, 5)).toBe(false);
});
test('isInSleepWindow uses tz', () => {
  const d = new Date('2026-03-01T15:00:00Z'); // 00:00 Tokyo next day
  expect(isInSleepWindow(d, 'Asia/Tokyo', '23:00:00', '07:00:00')).toBe(true);
  expect(isInSleepWindow(d, 'Europe/London', '23:00', '07:00')).toBe(false);
});
test('countdown days', () => {
  const now = new Date('2026-03-01T00:00:00Z');
  expect(countdownDays(now, null)).toBeNull();
  expect(countdownDays(now, new Date('2026-03-13T00:00:00Z'))).toBe(12);
  expect(countdownDays(now, new Date('2026-03-01T01:00:00Z'))).toBe(1);
  expect(countdownDays(now, new Date('2026-02-28T00:00:00Z'))).toBe(0);
});
test('timeline has 96 entries at 15 min, floored start, precomputed clock', () => {
  const now = new Date('2026-03-01T12:07:30Z');
  const t = buildWidgetTimeline(now, base, 'Asia/Tokyo', new Date('2026-03-13T12:00:00Z'));
  expect(t).toHaveLength(96);
  expect(t[0].date.toISOString()).toBe('2026-03-01T12:00:00.000Z');
  expect(t[1].date.getTime() - t[0].date.getTime()).toBe(15 * 60_000);
  expect(t[95].date.toISOString()).toBe('2026-03-02T11:45:00.000Z');
  expect(t[0].props.partnerTime).toBe('21:00');
  expect(t[4].props.partnerTime).toBe('22:00');
  expect(t[0].props.countdownDays).toBe(12);
  expect(t.find((e) => e.props.isSleeping)?.props.partnerTime).toBe('23:00');
});
