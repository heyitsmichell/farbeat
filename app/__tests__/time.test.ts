import { agoLabel, buildWidgetTimeline, countdownDays, formatPartnerTime, inSleepWindowMinutes, isInSleepWindow, type WidgetProps } from '../src/lib/time';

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
  const now = new Date(2026, 2, 1, 12, 0);
  expect(countdownDays(now, null)).toBeNull();
  expect(countdownDays(now, new Date(2026, 2, 13, 9, 0))).toBe(12);
  expect(countdownDays(now, new Date(2026, 2, 2, 1, 0))).toBe(1); // calendar days, not 24 h blocks
  expect(countdownDays(now, new Date(2026, 2, 1, 23, 0))).toBe(0); // arrival day
  expect(countdownDays(now, new Date(2026, 1, 28, 0, 0))).toBe(0);
});
test('timeline has 96 entries at 15 min, floored start, precomputed clock', () => {
  const now = new Date('2026-03-01T12:07:30Z');
  const t = buildWidgetTimeline(now, base, 'Asia/Tokyo', new Date('2026-03-13T12:00:00Z'));
  expect(t).toHaveLength(96);
  expect(t[0].date.toISOString()).toBe('2026-03-01T12:00:00.000Z');
  expect(t[1].date.getTime() - t[0].date.getTime()).toBe(15 * 60_000);
  expect(t[95].date.toISOString()).toBe('2026-03-02T11:45:00.000Z');
  expect(t[0].props.partnerTime).toBe('about 21:00');
  expect(t[4].props.partnerTime).toBe('about 22:00');
  expect(t[0].props.countdownDays).toBe(12);
  expect(t.find((e) => e.props.isSleeping)?.props.partnerTime).toBe('about 23:00');
});

import { showFeltLine } from '../src/lib/delight/taps';

describe('agoLabel', () => {
  const now = new Date('2026-01-10T12:00:00Z');
  it('formats relative times', () => {
    expect(agoLabel('2026-01-10T11:59:50Z', now)).toBe('just now');
    expect(agoLabel('2026-01-10T11:58:00Z', now)).toBe('2 min ago');
    expect(agoLabel('2026-01-10T09:00:00Z', now)).toBe('3 h ago');
    expect(agoLabel('2026-01-08T12:00:00Z', now)).toBe('2 d ago');
    expect(agoLabel('2026-01-10T12:05:00Z', now)).toBe('just now');
  });
});

describe('showFeltLine', () => {
  const now = new Date('2026-01-10T00:30:00Z');
  it('hides a felt line from yesterday with nothing sent today', () => {
    expect(showFeltLine('2026-01-09T20:00:00Z', 0, 'UTC', now)).toBe(false);
    expect(showFeltLine('2026-01-09T20:00:00Z', 2, 'UTC', now)).toBe(false);
  });
  it('shows a felt line from today', () => {
    expect(showFeltLine('2026-01-10T00:10:00Z', 1, 'UTC', now)).toBe(true);
    expect(showFeltLine(null, 1, 'UTC', now)).toBe(false);
  });
});
