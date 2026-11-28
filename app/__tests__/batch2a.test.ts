import { offsetPhrase, partnerOffsetPill, decideTimezone, tzOffsetMinutes, offsetDescription } from '../src/lib/time';
import { shouldShowNotificationsPrompt, mapPermission } from '../src/lib/notificationsLogic';
import { finePrint, proRequiredFeature, staticOffers, FEATURE_COPY } from '../src/lib/proLogic';
import { inviteUrl, TERMS_URL, SITE_URL } from '../src/lib/links';
import { sanitizePrefs, PREF_KEYS } from '../src/lib/prefsLogic';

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

describe('notification prompt eligibility', () => {
  const ok = { status: 'undetermined' as const, alreadyShown: false, paired: true, onToday: true, live: false, busyScreen: false };
  test('shows when everything lines up', () => expect(shouldShowNotificationsPrompt(ok)).toBe(true));
  test.each([
    [{ status: 'granted' }], [{ status: 'denied' }], [{ status: null }], [{ alreadyShown: true }],
    [{ paired: false }], [{ onToday: false }], [{ live: true }], [{ busyScreen: true }],
  ])('blocked by %j', (o) => expect(shouldShowNotificationsPrompt({ ...ok, ...o } as never)).toBe(false));
  test('mapPermission', () => {
    expect(mapPermission({ granted: true, status: 'granted' })).toBe('granted');
    expect(mapPermission({ granted: false, status: 'denied' })).toBe('denied');
    expect(mapPermission({ granted: false, status: 'undetermined' })).toBe('undetermined');
  });
});

describe('store copy and routing', () => {
  const o = staticOffers();
  test('annual fine print states auto-renew', () => {
    expect(finePrint('annual', o)).toBe('Free for 7 days, then $29.99 a year. Renews automatically each year until you cancel, at least 24 hours before it renews, in your store settings. We remind you on day 5.');
    expect(finePrint('monthly', o)).toBe('$4.99 a month, renews automatically each month until you cancel in your store settings.');
  });
  test('exact feature keys only', () => {
    for (const k of ['voice', 'ritual', 'touch', 'guess_custom', 'mission_swap']) expect(proRequiredFeature({ message: 'PRO_REQUIRED', detail: k, hint: k })).toBe(k);
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', hint: 'update' })).toBe('generic');
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', hint: 'INVALID_DATE' })).toBe('generic');
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', hint: 'custom' })).toBe('generic');
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', hint: 'call' })).toBe('generic');
    expect(Object.keys(FEATURE_COPY)).not.toContain('call_decks');
  });
  test('links', () => {
    expect(inviteUrl('ABC234')).toBe(`${SITE_URL}/i/ABC234`);
    expect(TERMS_URL).toBe(`${SITE_URL}/terms`);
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

describe('notification permission mapping (Android)', () => {
  it('treats denied-but-can-ask as undetermined', () => {
    const { mapPermission } = require('../src/lib/notificationsLogic');
    expect(mapPermission({ status: 'denied', canAskAgain: true })).toBe('undetermined');
    expect(mapPermission({ status: 'denied', canAskAgain: false })).toBe('denied');
    expect(mapPermission({ status: 'granted', granted: true })).toBe('granted');
  });
});
