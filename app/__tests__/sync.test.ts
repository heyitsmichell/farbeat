const result: Record<string, any> = {};
const builder = (table: string): any => new Proxy({}, {
  get: (_t, p) => (p === 'maybeSingle' || p === 'single' ? async () => result[table] : () => builder(table)),
});
jest.mock('../src/lib/supabase', () => ({ supabase: { from: (t: string) => builder(t), auth: { getSession: async () => ({ data: { session: {} } }) } } }));
jest.mock('../src/sync/outboxClient', () => ({ getOutbox: async () => ({}) }));
const mockStore = new Map<string, string>();
let mockOps = Infinity;
const tick = () => { if (mockOps-- <= 0) throw new Error('crash'); };
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { tick(); mockStore.set(k, v); },
  deleteItemAsync: async (k: string) => { tick(); mockStore.delete(k); },
}));

import { fetchMyCouple } from '../src/lib/data';
import { rawChunked } from '../src/lib/secureChunked';
import { withTimeout, FIRST_ATTEMPT_MS, REQUEST_TIMEOUT_MS } from '../src/lib/fetchTimeout';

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

{ // secureChunked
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
}

describe('request timeout (C-02)', () => {
  test('adds an abort signal when none is given', async () => {
    let seen: AbortSignal | undefined;
    const f = withTimeout((async (_i: any, init?: RequestInit) => { seen = init?.signal ?? undefined; return new Response('ok'); }) as any, 50);
    await f('http://x');
    expect(seen).toBeDefined();
    expect(seen!.aborted).toBe(false);
  });
  test('aborts a hung request', async () => {
    const f = withTimeout(((_i: any, init?: RequestInit) => new Promise((_r, rej) => { init!.signal!.addEventListener('abort', () => rej(new Error('aborted'))); })) as any, 20);
    await expect(f('http://x')).rejects.toThrow('aborted');
  });
  test('keeps a caller signal untouched', async () => {
    const mine = new AbortController(); let seen: any;
    await withTimeout((async (_i: any, init?: RequestInit) => { seen = init?.signal; return new Response('ok'); }) as any)('http://x', { signal: mine.signal });
    expect(seen).toBe(mine.signal);
  });
});

describe('first-attempt timeout + retry (RT2-iOS-01)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const hang = (_i: any, init?: RequestInit) => new Promise<Response>((_r, rej) => { init!.signal!.addEventListener('abort', () => rej(new Error('aborted'))); });
  test('GET times out at 8 s then succeeds on retry', async () => {
    const base = jest.fn().mockImplementationOnce(hang).mockResolvedValueOnce(new Response('ok'));
    const p = withTimeout(base as any)('http://x');
    await jest.advanceTimersByTimeAsync(FIRST_ATTEMPT_MS);
    expect((await p).status).toBe(200);
    expect(base).toHaveBeenCalledTimes(2);
  });
  test('PATCH network error then success', async () => {
    const base = jest.fn().mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce(new Response('ok'));
    const r = await withTimeout(base as any)('http://x', { method: 'PATCH', body: '{}' });
    expect(r.status).toBe(200);
    expect(base).toHaveBeenCalledTimes(2);
  });
  test('retry uses the full timeout then rejects', async () => {
    const base = jest.fn().mockImplementation(hang);
    const out = withTimeout(base as any)('http://x').catch((e) => e);
    await jest.advanceTimersByTimeAsync(FIRST_ATTEMPT_MS);
    expect(base).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(((await out) as Error).message).toBe('aborted');
  });
  test('POST is a single attempt', async () => {
    const base = jest.fn().mockImplementation(hang);
    const out = withTimeout(base as any)('http://x', { method: 'POST', body: '{}' }).catch((e) => e);
    await jest.advanceTimersByTimeAsync(FIRST_ATTEMPT_MS + 100);
    expect(base).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(((await out) as Error).message).toBe('aborted');
    expect(base).toHaveBeenCalledTimes(1);
  });
  test('caller signal bypasses the wrapper', async () => {
    const mine = new AbortController(); const base = jest.fn().mockResolvedValue(new Response('ok'));
    await withTimeout(base as any)('http://x', { signal: mine.signal });
    expect(base.mock.calls[0][1].signal).toBe(mine.signal);
  });
  test('HTTP 500 is not retried', async () => {
    const base = jest.fn().mockResolvedValue(new Response('no', { status: 500 }));
    expect((await withTimeout(base as any)('http://x', { method: 'PATCH', body: '{}' })).status).toBe(500);
    expect(base).toHaveBeenCalledTimes(1);
  });
});
