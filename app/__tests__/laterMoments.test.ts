jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));

import { AWAY_MIN_MS, anniversaryTitle, anniversaryYears, awayRows, isBirthday, shouldShowAway, type AwaySummary } from '../src/lib/digest';

const none: AwaySummary = { hearts: 0, hugs: 0, heartbeats: 0, touches: 0, doodles: 0, voices: 0, letters: 0, answeredPrompt: false };
const H = 3_600_000;

test('away shows only after 8 h with items, and never beside the wake digest', () => {
  const base = { awayMs: 9 * H, itemCount: 2, digestShowing: false, dismissed: false };
  expect(shouldShowAway(base)).toBe(true);
  expect(shouldShowAway({ ...base, awayMs: AWAY_MIN_MS })).toBe(true);
  expect(shouldShowAway({ ...base, awayMs: AWAY_MIN_MS - 1 })).toBe(false);
  expect(shouldShowAway({ ...base, awayMs: null })).toBe(false);
  expect(shouldShowAway({ ...base, itemCount: 0 })).toBe(false);
  expect(shouldShowAway({ ...base, digestShowing: true })).toBe(false);
  expect(shouldShowAway({ ...base, dismissed: true })).toBe(false);
});

test('away rows are plural aware and routed', () => {
  const rows = awayRows({ ...none, hearts: 3, doodles: 1, voices: 1, answeredPrompt: true });
  expect(rows.map((r) => r.label)).toEqual(['3 hearts', 'A doodle', 'A voice note', 'Answered today’s question']);
  expect(rows.map((r) => r.route)).toEqual(['/(tabs)', '/doodle', '/voice', '/prompt/today']);
  expect(awayRows({ ...none, hearts: 1, letters: 2, voices: 2 }).map((r) => r.label)).toEqual(['A heart', '2 voice notes', '2 letters']);
  expect(awayRows(none)).toEqual([]);
});

test('anniversary years, with Feb 29 celebrated on Feb 28 in non-leap years', () => {
  expect(anniversaryYears('2024-06-15', { y: 2026, m: 6, d: 15 })).toBe(2);
  expect(anniversaryYears('2025-06-15', { y: 2026, m: 6, d: 15 })).toBe(1);
  expect(anniversaryYears('2026-06-15', { y: 2026, m: 6, d: 15 })).toBeNull();
  expect(anniversaryYears('2024-06-15', { y: 2026, m: 6, d: 16 })).toBeNull();
  expect(anniversaryYears(null, { y: 2026, m: 6, d: 15 })).toBeNull();
  expect(anniversaryYears('2020-02-29', { y: 2027, m: 2, d: 28 })).toBe(7);
  expect(anniversaryYears('2020-02-29', { y: 2027, m: 3, d: 1 })).toBeNull();
  expect(anniversaryYears('2020-02-29', { y: 2028, m: 2, d: 29 })).toBe(8);
  expect(anniversaryYears('2020-02-29', { y: 2028, m: 2, d: 28 })).toBeNull();
  expect(anniversaryTitle(1)).toBe('1 year since you got together');
  expect(anniversaryTitle(2)).toBe('2 years since you got together');
});

test('partner birthday uses the partner timezone', () => {
  // 2026-03-10 20:00 UTC is already Mar 11 in Auckland and still Mar 10 in Los Angeles.
  const t = Date.UTC(2026, 2, 10, 20, 0);
  expect(isBirthday(3, 11, t, 'Pacific/Auckland')).toBe(true);
  expect(isBirthday(3, 11, t, 'America/Los_Angeles')).toBe(false);
  expect(isBirthday(3, 10, t, 'America/Los_Angeles')).toBe(true);
  expect(isBirthday(null, null, t, 'UTC')).toBe(false);
  expect(isBirthday(2, 29, Date.UTC(2027, 1, 28, 12), 'UTC')).toBe(true);
});
