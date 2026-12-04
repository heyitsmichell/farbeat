import { VIBES, vibePhrases } from '../src/theme/tokens';
import { inWindow, summarizeDigest, wakeWindow } from '../src/lib/digest';
import { isQuiet, monthRange, recapMonth, summarizeMonth, type RecapRows } from '../src/lib/recap';
import fs from 'fs';
import path from 'path';
import { ERROR_COPY, friendlyError } from '../src/lib/errors';

describe('vibePhrases', () => {
  it('has the right verb phrase for all five vibes', () => {
    expect(VIBES).toHaveLength(5);
    expect(vibePhrases).toEqual({
      missing_you: 'is missing you',
      busy: 'is a bit busy',
      need_a_hug: 'needs a hug',
      ready_to_call: 'is ready to call',
      sleeping: 'is out like a light',
    });
  });
  it('reads as a sentence', () => {
    expect(`Mika ${vibePhrases.need_a_hug}`).toBe('Mika needs a hug');
  });
});

{ // digest
const SG = 'Asia/Singapore';
const none = { hearts: 0, hugs: 0, heartbeats: 0, letters: 0, tuckedIn: false };

describe('wakeWindow', () => {
  test('cross-midnight window ending 07:30 SG', () => {
    const w = wakeWindow(new Date('2026-11-26T00:10:00Z'), SG, '23:30', '07:30')!; // 08:10 SG
    expect(new Date(w.endMs).toISOString()).toBe('2026-11-25T23:30:00.000Z');
    expect(new Date(w.startMs).toISOString()).toBe('2026-11-25T15:30:00.000Z');
    expect(w.wakeDay).toBe('2026-11-26');
  });
  test('still asleep, or too long after waking -> null', () => {
    expect(wakeWindow(new Date('2026-11-25T20:00:00Z'), SG, '23:30', '07:30')).toBeNull(); // 04:00 SG
  });
  test('unset or equal', () => {
    expect(wakeWindow(new Date(), SG, null, '07:00')).toBeNull();
    expect(wakeWindow(new Date(), SG, '07:00', '07:00')).toBeNull();
  });
  test('same-day window (nap 13:00-15:00)', () => {
    const w = wakeWindow(new Date('2026-11-26T08:00:00Z'), SG, '13:00', '15:00')!; // 16:00 SG
    expect(new Date(w.endMs).toISOString()).toBe('2026-11-26T07:00:00.000Z');
    expect(new Date(w.startMs).toISOString()).toBe('2026-11-26T05:00:00.000Z');
  });
  test('inWindow bounds', () => {
    const w = { startMs: 1000, endMs: 2000 };
    expect(inWindow(new Date(1500).toISOString(), w)).toBe(true);
    expect(inWindow(new Date(2500).toISOString(), w)).toBe(false);
  });
});

describe('summarizeDigest', () => {
  test('empty -> null', () => expect(summarizeDigest('Mika', none)).toBeNull());
  test('hearts + tuck-in', () => {
    expect(summarizeDigest('Mika', { ...none, hearts: 3, tuckedIn: true })!.sentence).toBe('While you slept, Mika sent 3 hearts and tucked you in.');
  });
  test('pluralization and list', () => {
    expect(summarizeDigest('Mika', { ...none, hearts: 1, hugs: 1, heartbeats: 2 })!.sentence).toBe('While you slept, Mika sent a heart, sent a hug and sent 2 heartbeats.');
    expect(summarizeDigest('Mika', { ...none, letters: 1 })!.sentence).toBe('While you slept, Mika left you a letter.');
  });
  test('vibe only keeps note', () => {
    const d = summarizeDigest('Mika', { ...none, vibe: { label: 'Missing you', note: ' sleep well ' } })!;
    expect(d.sentence).toBe('While you slept, Mika checked in.');
    expect(d.vibeLine).toBe('Last vibe: Missing you');
    expect(d.note).toBe('sleep well');
  });
});

describe('recap', () => {
  const range = monthRange(2026, 10, SG);
  const empty: RecapRows = { taps: [], heartbeats: [], handHolds: [], letters: [], answers: [], prompts: [], other: [], songs: [] };
  test('monthRange in SG', () => {
    expect(new Date(range.startMs).toISOString()).toBe('2026-10-31T16:00:00.000Z');
    expect(new Date(range.endMs).toISOString()).toBe('2026-11-30T16:00:00.000Z');
  });
  test('recapMonth: early month shows previous', () => {
    expect(recapMonth(new Date('2026-12-02T05:00:00Z'), SG)).toEqual({ year: 2026, month0: 10, isNew: true });
    expect(recapMonth(new Date('2027-01-01T05:00:00Z'), SG)).toEqual({ year: 2026, month0: 11, isNew: true });
    expect(recapMonth(new Date('2026-11-20T05:00:00Z'), SG)).toEqual({ year: 2026, month0: 10, isNew: false });
  });
  test('counts, days of us in tz, quote', () => {
    const rows: RecapRows = {
      ...empty,
      taps: [
        { sender_id: 'me', created_at: '2026-10-31T17:00:00Z', kind: 'heart' }, // Nov 1 SG
        { sender_id: 'them', created_at: '2026-11-01T01:00:00Z', kind: 'heart' }, // Nov 1 SG
        { sender_id: 'them', created_at: '2026-11-03T01:00:00Z', kind: 'hug' },
        { sender_id: 'me', created_at: '2026-10-30T01:00:00Z', kind: 'heart' }, // outside
      ],
      heartbeats: [{ sender_id: 'me', created_at: '2026-11-10T01:00:00Z' }],
      prompts: [{ id: 'p2', prompt_date: '2026-11-08' }, { id: 'p1', prompt_date: '2026-11-04' }],
      answers: [
        { couple_prompt_id: 'p2', user_id: 'me', body: 'later', created_at: '2026-11-08T01:00:00Z' },
        { couple_prompt_id: 'p2', user_id: 'them', body: 'later2', created_at: '2026-11-08T02:00:00Z' },
        { couple_prompt_id: 'p1', user_id: 'me', body: 'first mine', created_at: '2026-11-04T01:00:00Z' },
        { couple_prompt_id: 'p1', user_id: 'them', body: 'first theirs', created_at: '2026-11-04T03:00:00Z' },
      ],
    };
    const r = summarizeMonth(rows, 'me', SG, range);
    expect(r).toMatchObject({ heartsMine: 1, heartsTheirs: 1, hugs: 1, heartbeats: 1, promptsBoth: 2, daysOfUs: 5 });
    expect(r.quote).toEqual({ mine: 'first mine', theirs: 'first theirs' });
    expect(isQuiet(r)).toBe(false);
  });
  test('songs: counts, song of the month prefers loved, counts toward days and total', () => {
    const sg = (by: string, iso: string, title: string, loved?: string) => ({ sender_id: by, created_at: iso, title, artist: 'A', artwork_url: null, loved_at: loved ?? null });
    const rows: RecapRows = { ...empty, songs: [
      sg('me', '2026-11-02T01:00:00Z', 'one'), sg('them', '2026-11-03T01:00:00Z', 'loved one', 'x'), sg('them', '2026-11-20T01:00:00Z', 'latest'), sg('me', '2026-10-01T01:00:00Z', 'outside'),
    ] };
    const r = summarizeMonth(rows, 'me', SG, range);
    expect(r).toMatchObject({ songsMine: 1, songsTheirs: 2, daysOfUs: 3, total: 3 });
    expect(r.songOfMonth).toMatchObject({ title: 'loved one', mine: false });
    expect(isQuiet(r)).toBe(false);
    const r2 = summarizeMonth({ ...empty, songs: [sg('me', '2026-11-02T01:00:00Z', 'a'), sg('me', '2026-11-05T01:00:00Z', 'b')] }, 'me', SG, range);
    expect(r2.songOfMonth?.title).toBe('b');
    expect(summarizeMonth(empty, 'me', SG, range)).toMatchObject({ songsMine: 0, songsTheirs: 0, songOfMonth: null });
  });
  test('almost nothing is quiet; zero rows too', () => {
    const r = summarizeMonth({ ...empty, taps: [{ sender_id: 'me', created_at: '2026-11-05T01:00:00Z' }] }, 'me', SG, range);
    expect(isQuiet(r)).toBe(true);
    expect(summarizeMonth(empty, 'me', SG, range).quote).toBeNull();
  });
});

describe('digest window ends after 6 hours (QA-E09)', () => {
  test('gone at 9:15 pm for a 07:30 wake, still there at 10:00', () => {
    expect(wakeWindow(new Date('2026-11-26T13:15:00Z'), SG, '23:30', '07:30')).toBeNull(); // 21:15 SG
    expect(wakeWindow(new Date('2026-11-26T02:00:00Z'), SG, '23:30', '07:30')).not.toBeNull(); // 10:00 SG
  });
});
}

// QA-B03: every code raised by private.err('X') in the migrations has user-facing copy.
describe('ERROR_COPY covers every migration error code', () => {
  const dir = path.join(__dirname, '..', '..', 'supabase', 'migrations');
  const codes = new Set<string>();
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.sql'))) {
    for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/private\.err\('([A-Z_]+)'/g)) codes.add(m[1]);
  }
  test('found some codes', () => expect(codes.size).toBeGreaterThan(20));
  test.each([...codes])('%s has copy', (code) => expect(ERROR_COPY[code]).toBeTruthy());
});

test('friendly errors for new codes', () => {
  expect(friendlyError(new Error('NOT_REVEALED'))).toMatch(/Answer the question/);
  expect(friendlyError({ message: 'CANNOT_REACT_OWN' })).toMatch(/own answer/);
  expect(friendlyError('NOT_PAIRED')).toMatch(/paired/);
  expect(friendlyError('RATE_LIMITED')).toMatch(/Too many/);
});
