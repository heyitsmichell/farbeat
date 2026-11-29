jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
import { drewBackAfter } from '../src/lib/togetherApi';

describe('drewBackAfter', () => {
  it('false when I have sent nothing', () => {
    expect(drewBackAfter(null, '2026-11-01T10:00:00Z')).toBe(false);
    expect(drewBackAfter(undefined, null)).toBe(false);
  });
  it('true when partner has sent none', () => expect(drewBackAfter('2026-11-01T10:00:00Z', null)).toBe(true));
  it('true only when mine is newer', () => {
    expect(drewBackAfter('2026-11-02T10:00:00Z', '2026-11-01T10:00:00Z')).toBe(true);
    expect(drewBackAfter('2026-11-01T10:00:00Z', '2026-11-02T10:00:00Z')).toBe(false);
    expect(drewBackAfter('2026-11-01T10:00:00Z', '2026-11-01T10:00:00Z')).toBe(false);
  });
});
