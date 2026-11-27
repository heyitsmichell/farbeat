jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
import { keysFor, EVENTS } from '../src/sync/realtime';

test('every contract event maps to at least one query key', () => {
  for (const e of EVENTS) expect(keysFor(e, 'c1').length).toBeGreaterThan(0);
  expect(keysFor('vibe', 'c1')).toEqual([['vibes', 'c1']]);
});
