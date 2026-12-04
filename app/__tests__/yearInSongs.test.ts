import { isYearWorthShowing, summarizeYear, yearInSongsWindow, yearRange, type YearSong } from '../src/lib/yearInSongs';

const SG = 'Asia/Singapore';
const song = (iso: string, o: Partial<YearSong> = {}): YearSong => ({ sender_id: 'me', created_at: iso, title: 't', artist: null, art_url: null, ...o });

describe('yearInSongsWindow', () => {
  test('1 Dec to 15 Jan local, any year', () => {
    expect(yearInSongsWindow(new Date('2026-11-30T15:59:00Z'), SG)).toBeNull(); // 30 Nov 23:59 SG
    expect(yearInSongsWindow(new Date('2026-11-30T16:00:00Z'), SG)).toBe(2026); // 1 Dec 00:00 SG
    expect(yearInSongsWindow(new Date('2026-12-31T12:00:00Z'), 'UTC')).toBe(2026);
    expect(yearInSongsWindow(new Date('2027-01-15T15:59:00Z'), SG)).toBe(2026); // 15 Jan 23:59 SG
    expect(yearInSongsWindow(new Date('2027-01-15T16:00:00Z'), SG)).toBeNull(); // 16 Jan 00:00 SG
    expect(yearInSongsWindow(new Date('2027-07-01T00:00:00Z'), SG)).toBeNull();
  });
  test('non-2026 years', () => {
    expect(yearInSongsWindow(new Date('2027-12-03T10:00:00Z'), SG)).toBe(2027);
    expect(yearInSongsWindow(new Date('2031-01-02T10:00:00Z'), SG)).toBe(2030);
  });
});

describe('summarizeYear', () => {
  test('range is local year', () => {
    expect(new Date(yearRange(2027, SG).startMs).toISOString()).toBe('2026-12-31T16:00:00.000Z');
  });
  test('counts, top artist tie to earliest, busiest month, first, streak', () => {
    const rows = [
      song('2027-03-01T01:00:00Z', { artist: 'B', loved_at: 'x', title: 'first' }),
      song('2027-03-02T01:00:00Z', { artist: 'A', sender_id: 'them' }),
      song('2027-03-03T01:00:00Z', { artist: 'A', loved_at: 'y' }),
      song('2027-03-04T01:00:00Z', { artist: 'B', sender_id: 'them' }),
      song('2027-03-10T01:00:00Z'),
      song('2027-06-10T01:00:00Z', { loved_at: 'z' }),
      song('2026-12-31T15:00:00Z', { artist: 'Out' }), // 2026 in SG? 23:00 on 31 Dec 2026 -> outside 2027
      song('2026-12-31T16:30:00Z', { artist: 'Edge', title: 'edge' }), // 1 Jan 2027 00:30 SG -> inside
    ];
    const s = summarizeYear(rows, 'me', 'Sam', SG, 2027);
    expect(s.year).toBe(2027);
    expect(s.total).toBe(7);
    expect(s.mine).toBe(5);
    expect(s.theirs).toBe(2);
    expect(s.firstSong?.title).toBe('edge');
    expect(s.topArtist).toEqual({ name: 'B', count: 2 }); // B and A tie at 2; B seen first
    expect(s.busiestMonth).toBe(2);
    expect(s.loved).toHaveLength(3);
    expect(s.longestStreakDays).toBe(4); // 1 Jan, then 1 Mar..4 Mar -> 4
    expect(isYearWorthShowing(s)).toBe(true);
  });
  test('loved capped at 5; empty year', () => {
    const many = Array.from({ length: 8 }, (_, i) => song(`2027-02-0${i + 1}T01:00:00Z`, { loved_at: 'x' }));
    expect(summarizeYear(many, 'me', 'Sam', SG, 2027).loved).toHaveLength(5);
    const e = summarizeYear([], 'me', 'Sam', SG, 2027);
    expect(e).toMatchObject({ total: 0, topArtist: null, firstSong: null, busiestMonth: null, longestStreakDays: 0 });
    expect(isYearWorthShowing(e)).toBe(false);
  });
  test('worth showing threshold', () => {
    expect(isYearWorthShowing({ total: 4 })).toBe(false);
    expect(isYearWorthShowing({ total: 5 })).toBe(true);
  });
});
