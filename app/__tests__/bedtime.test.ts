import { asleepLine, bedtimeActive, bedtimeChip, countdownPhase, daysToGo, partnerAsleep } from '../src/lib/bedtime';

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
