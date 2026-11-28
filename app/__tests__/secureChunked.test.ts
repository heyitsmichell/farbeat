const mockStore = new Map<string, string>();
let mockOps = Infinity;
const tick = () => { if (mockOps-- <= 0) throw new Error('crash'); };
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { tick(); mockStore.set(k, v); },
  deleteItemAsync: async (k: string) => { tick(); mockStore.delete(k); },
}));
import { rawChunked } from '../src/lib/secureChunked';

const big = (c: string) => c.repeat(5000); // 3 chunks
const legacy = (v: string) => { mockStore.set('k__n', '3'); mockStore.set('k__0', v.slice(0, 1800)); mockStore.set('k__1', v.slice(1800, 3600)); mockStore.set('k__2', v.slice(3600)); };
beforeEach(() => { mockStore.clear(); mockOps = Infinity; });

test('round trip small and large values, no leftovers', async () => {
  await rawChunked.setItem('k', 'small'); expect(await rawChunked.getItem('k')).toBe('small');
  await rawChunked.setItem('k', big('x')); expect(await rawChunked.getItem('k')).toBe(big('x'));
  await rawChunked.setItem('k', 'tiny'); expect(await rawChunked.getItem('k')).toBe('tiny');
  expect([...mockStore.keys()]).toEqual(['k']);
});

test('reads sessions written by the old format (count key + chunks, and plain)', async () => {
  legacy(big('y'));
  expect(await rawChunked.getItem('k')).toBe(big('y'));
  mockStore.clear(); mockStore.set('k', 'plain');
  expect(await rawChunked.getItem('k')).toBe('plain');
});

test('rewriting an old-format value cleans it up', async () => {
  legacy(big('y'));
  await rawChunked.setItem('k', big('z'));
  expect(await rawChunked.getItem('k')).toBe(big('z'));
  expect(mockStore.has('k__n')).toBe(false); expect(mockStore.has('k__0')).toBe(false);
});

test.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])('crash after %i writes: old value or new value, never a broken one', async (n) => {
  await rawChunked.setItem('k', big('o'));
  mockOps = n;
  await rawChunked.setItem('k', big('n')).catch(() => {});
  mockOps = Infinity;
  expect([big('o'), big('n')]).toContain(await rawChunked.getItem('k'));
  await rawChunked.setItem('k', big('r')); // the next write always recovers
  expect(await rawChunked.getItem('k')).toBe(big('r'));
});

test('crash while writing new chunks over an old-format value keeps the old one readable', async () => {
  legacy(big('y'));
  mockOps = 2;
  await rawChunked.setItem('k', big('n')).catch(() => {});
  mockOps = Infinity;
  expect(await rawChunked.getItem('k')).toBe(big('y'));
});

test('removeItem removes every format', async () => {
  await rawChunked.setItem('k', big('x'));
  mockStore.set('k__n', '1'); mockStore.set('k__0', 'old'); mockStore.set('k', 'plain');
  await rawChunked.removeItem('k');
  expect(mockStore.size).toBe(0);
});
