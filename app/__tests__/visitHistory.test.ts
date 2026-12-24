import { getVisitHistory, olderTitle, opensMemories, pastelAt, visitDates, visitHeading, visitLines } from '../src/lib/visitHistory';

const mockRpc = jest.fn();
jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

// Local wall times, so the expected dates hold in any test zone.
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();

describe('getVisitHistory', () => {
  it('returns the RPC payload', async () => {
    mockRpc.mockResolvedValueOnce({ data: { visits: [], older_count: 3 }, error: null });
    await expect(getVisitHistory()).resolves.toEqual({ visits: [], older_count: 3 });
    expect(mockRpc).toHaveBeenCalledWith('get_visit_history');
  });
  it('throws instead of looking empty', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'NOT_PAIRED' } });
    await expect(getVisitHistory()).rejects.toEqual({ message: 'NOT_PAIRED' });
  });
});

describe('visitHeading', () => {
  it('prefers the place and keeps a title as a second line', () => {
    expect(visitHeading({ place: 'Lisbon', title: 'Birthday' })).toEqual({ heading: 'Lisbon', sub: 'Birthday' });
    expect(visitHeading({ place: null, title: 'Birthday' })).toEqual({ heading: 'Birthday', sub: null });
    expect(visitHeading({ place: ' ', title: null })).toEqual({ heading: 'A visit', sub: null });
  });
});

describe('visitDates', () => {
  it('writes a range in one year', () => {
    expect(visitDates({ arrive: at(2026, 8, 8), leave: at(2026, 8, 16), nights: 8 })).toBe('Aug 8 to Aug 16, 2026');
  });
  it('writes both years when they differ', () => {
    expect(visitDates({ arrive: at(2025, 12, 30), leave: at(2026, 1, 3), nights: 4 })).toBe('Dec 30, 2025 to Jan 3, 2026');
  });
  it('writes one date without a leave time or nights', () => {
    expect(visitDates({ arrive: at(2026, 4, 2), leave: null, nights: null })).toBe('Apr 2, 2026');
    expect(visitDates({ arrive: at(2026, 4, 2, 9), leave: at(2026, 4, 2, 20), nights: 0 })).toBe('Apr 2, 2026');
  });
  it('never contradicts the night count', () => {
    expect(visitDates({ arrive: at(2026, 8, 8, 23), leave: at(2026, 8, 17, 1), nights: 8 })).toBe('Aug 8 to Aug 16, 2026');
  });
});

describe('visitLines', () => {
  it('matches the design, with singulars', () => {
    expect(visitLines({ nights: 8, ideas_done: 5, memories: 14 })).toEqual(['8 nights · 5 ideas done', '14 memories']);
    expect(visitLines({ nights: 1, ideas_done: 1, memories: 1 })).toEqual(['1 night · 1 idea done', '1 memory']);
  });
  it('leaves out unknown and zero parts', () => {
    expect(visitLines({ nights: null, ideas_done: 2, memories: 0 })).toEqual(['2 ideas done']);
    expect(visitLines({ nights: 0, ideas_done: 0, memories: 0 })).toEqual([]);
  });
});

describe('tiles', () => {
  it('repeats the pastels and counts older visits', () => {
    expect([0, 1, 2, 3, 4, 5].map(pastelAt)).toEqual(['butter', 'mint', 'sky', 'lavender', 'blush', 'butter']);
    expect(olderTitle(3)).toBe('3 older visits');
    expect(olderTitle(1)).toBe('1 older visit');
  });
});

describe('opensMemories', () => {
  const stay = { arrive: at(2026, 8, 8), leave: at(2026, 8, 16), memories: 14 };
  it('opens a card with memories and both ends of the stay', () => {
    expect(opensMemories(stay)).toBe(true);
  });
  it('stays plain without memories or a leave time', () => {
    expect(opensMemories({ ...stay, memories: 0 })).toBe(false);
    expect(opensMemories({ ...stay, leave: null })).toBe(false);
  });
});
