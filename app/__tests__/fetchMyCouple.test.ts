const result: Record<string, any> = {};
const builder = (table: string): any => new Proxy({}, {
  get: (_t, p) => (p === 'maybeSingle' || p === 'single' ? async () => result[table] : () => builder(table)),
});
jest.mock('../src/lib/supabase', () => ({ supabase: { from: (t: string) => builder(t) } }));
jest.mock('../src/sync/outboxClient', () => ({ getOutbox: async () => ({}) }));
import { fetchMyCouple } from '../src/lib/data';

test('membership error throws (so react-query retries)', async () => {
  result.couple_members = { data: null, error: { message: 'network' } };
  await expect(fetchMyCouple('u')).rejects.toBeTruthy();
});
test('no membership row returns null', async () => {
  result.couple_members = { data: null, error: null };
  expect(await fetchMyCouple('u')).toBeNull();
});
test('couple query error throws', async () => {
  result.couple_members = { data: { couple_id: 'c' }, error: null };
  result.couples = { data: null, error: { message: 'boom' } };
  await expect(fetchMyCouple('u')).rejects.toBeTruthy();
});
