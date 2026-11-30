import { agoLabel, buildWidgetTimeline, countdownDays, formatPartnerTime, inSleepWindowMinutes, isInSleepWindow, type WidgetProps, offsetPhrase, partnerOffsetPill, decideTimezone, tzOffsetMinutes, offsetDescription } from '../src/lib/time';
import { showFeltLine } from '../src/lib/delight/taps';
import { formatClockAt, formatClockMinutes, uses24h } from '../src/lib/clockFormat';
import { asleepLine, bedtimeChip } from '../src/lib/bedtime';
import { setMeridiem, stepHour, stepMinute, toHHMM, toParts } from '../src/lib/timePicker';
import { formatCountdown } from '../src/lib/countdown';
import { placeFromTz } from '../src/lib/place';
import { sanitizePrefs, PREF_KEYS } from '../src/lib/prefsLogic';

{ // time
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
}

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

{ // timePicker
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
}

test('formats seconds as m:ss', () => {
  expect(formatCountdown(60)).toBe('1:00');
  expect(formatCountdown(59)).toBe('0:59');
  expect(formatCountdown(5)).toBe('0:05');
  expect(formatCountdown(0)).toBe('0:00');
  expect(formatCountdown(-3)).toBe('0:00');
});

describe('placeFromTz', () => {
  test('city zones', () => {
    expect(placeFromTz('Europe/Lisbon')).toBe('Lisbon');
    expect(placeFromTz('America/New_York')).toBe('New York');
    expect(placeFromTz('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
  });
  test('generic zones have no city', () => {
    for (const z of ['GMT', 'UTC', 'Etc/GMT', 'Etc/GMT+8', 'Etc/UTC', '', null, undefined]) expect(placeFromTz(z)).toBe('');
  });
});

{ // batch2a
const JAN = new Date('2026-01-15T12:00:00Z');
const JUL = new Date('2026-07-15T12:00:00Z');
describe('offset label', () => {
  test('Sydney vs Lisbon in January (summer in Sydney)', () => {
    expect(tzOffsetMinutes(JAN, 'Australia/Sydney')).toBe(660);
    expect(offsetPhrase(JAN, 'Australia/Sydney', 'Europe/Lisbon')).toBe('11 h behind you');
    expect(offsetPhrase(JAN, 'Europe/Lisbon', 'Australia/Sydney')).toBe('11 h ahead of you');
  });
  test('Sydney vs Lisbon in July (summer in Lisbon)', () => {
    expect(offsetPhrase(JUL, 'Australia/Sydney', 'Europe/Lisbon')).toBe('9 h behind you');
  });
  test('half-hour zone', () => {
    expect(offsetPhrase(JAN, 'Europe/Lisbon', 'Asia/Kolkata')).toBe('5½ h ahead of you');
    expect(offsetPhrase(JAN, 'Asia/Kolkata', 'Europe/Lisbon')).toBe('5½ h behind you');
  });
  test('same time and pill', () => {
    expect(offsetPhrase(JAN, 'Europe/Lisbon', 'Europe/London')).toBe('same time as you');
    expect(partnerOffsetPill(JAN, 'Australia/Sydney', 'Europe/Lisbon', 'Lisbon')).toBe('Lisbon · 11 h behind you');
    expect(partnerOffsetPill(JAN, null, 'Europe/Lisbon', 'Lisbon')).toBeNull();
  });
  test('offset description', () => {
    expect(offsetDescription(JAN, 'Australia/Sydney')).toBe('summer time, GMT+11');
    expect(offsetDescription(JUL, 'Australia/Sydney')).toBe('GMT+10');
    expect(offsetDescription(JAN, 'Asia/Kolkata')).toBe('GMT+5:30');
  });
});

describe('tz decision', () => {
  test('equal or missing -> none', () => {
    expect(decideTimezone({ device: 'Europe/Lisbon', profile: 'Europe/Lisbon', follow: true })).toBe('none');
    expect(decideTimezone({ device: null, profile: 'Europe/Lisbon', follow: true })).toBe('none');
  });
  test('follow on -> auto; off -> ask unless kept for this zone', () => {
    expect(decideTimezone({ device: 'Asia/Tokyo', profile: 'Europe/Lisbon', follow: true })).toBe('auto');
    expect(decideTimezone({ device: 'Asia/Tokyo', profile: 'Europe/Lisbon', follow: false })).toBe('ask');
    expect(decideTimezone({ device: 'Asia/Tokyo', profile: 'Europe/Lisbon', follow: false, keptFor: 'Asia/Tokyo' })).toBe('none');
    expect(decideTimezone({ device: 'Asia/Seoul', profile: 'Europe/Lisbon', follow: false, keptFor: 'Asia/Tokyo' })).toBe('ask');
  });
  test('follow_tz is sanitised and synced to the server', () => {
    expect(sanitizePrefs({ follow_tz: false })).toEqual({ follow_tz: false });
    expect(sanitizePrefs({ follow_tz: 'x' })).toEqual({});
    expect((PREF_KEYS as readonly string[]).includes('follow_tz')).toBe(true);
  });
});

describe('time zone: never change without asking first', () => {
  it('asks when the user has never answered (follow undefined)', () => {
    const { decideTimezone } = require('../src/lib/time');
    expect(decideTimezone({ device: 'GMT', profile: 'Asia/Singapore', follow: undefined })).toBe('ask');
    expect(decideTimezone({ device: 'GMT', profile: 'Asia/Singapore', follow: true })).toBe('auto');
    expect(decideTimezone({ device: 'GMT', profile: 'Asia/Singapore', follow: false, keptFor: 'GMT' })).toBe('none');
  });
});
}

describe('countdownDays is calendar days (C-11)', () => {
  test('arrival day is 0 even hours before landing; next day is 1', () => {
    expect(countdownDays(new Date(2026, 2, 13, 0, 5), new Date(2026, 2, 13, 22, 0))).toBe(0);
    expect(countdownDays(new Date(2026, 2, 12, 23, 59), new Date(2026, 2, 13, 0, 1))).toBe(1);
    expect(countdownDays(new Date(2026, 2, 1, 12), new Date(2026, 2, 13, 3))).toBe(12);
  });
  test('past and none', () => {
    expect(countdownDays(new Date(2026, 2, 14), new Date(2026, 2, 13))).toBe(0);
    expect(countdownDays(new Date(), null)).toBeNull();
  });
  test('stays whole across DST changes (US spring forward 2026-03-08, fall back 2026-11-01)', () => {
    expect(countdownDays(new Date(2026, 2, 7, 23), new Date(2026, 2, 9, 1))).toBe(2);
    expect(countdownDays(new Date(2026, 9, 31, 22), new Date(2026, 10, 2, 8))).toBe(2);
  });
});
