// QA-P2-269: an unreadable Keychain at app start is not "signed out".
import { AppState } from 'react-native';
import { LATE_RETRY_MS, loadFirstSession, MAX_ACTIVE_TRIES, RETRY_MS, SLOW_MS } from '../src/lib/firstSession';
import { fetchMyCouple } from '../src/lib/data';
import { fetchMyProfile } from '../src/lib/profile';
import { fetchEndedCouple } from '../src/lib/unpairApi';

const mockSentry = jest.fn();
jest.mock('@sentry/react-native', () => ({ captureMessage: (...a: unknown[]) => mockSentry(...a) }));

// The three queries that must never come back empty without a session. The server answers "nothing", as it might to anon.
const mockGetSession = jest.fn();
const mockRequest = jest.fn();
jest.mock('../src/lib/supabase', () => {
  const chain: any = new Proxy({}, {
    get: (_t, p) => (p === 'maybeSingle' || p === 'single' ? async () => { mockRequest(); return { data: null, error: null }; } : () => chain),
  });
  return { supabase: { auth: { getSession: () => mockGetSession() }, from: () => chain, rpc: async () => { mockRequest(); return { data: [], error: null }; } } };
});
jest.mock('../src/lib/mmkv', () => ({ prefs: { getBool: jest.fn(), set: jest.fn() } }));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: jest.fn(), useMyCouple: jest.fn() }));
jest.mock('../src/sync/outboxClient', () => ({ getOutbox: async () => ({}) }));

const session = { user: { id: 'u' } };
const offline = { data: { session: null }, error: Object.assign(new Error('fetch failed'), { name: 'AuthRetryableFetchError' }) };
const nothing = () => Promise.resolve(null);
const stored = () => Promise.resolve(session);
/** getSession that answers only when told to, as during a refresh without network. */
const pending = () => {
  let answer: (v: unknown) => void = () => {};
  const get = () => new Promise<never>((r) => { answer = r as never; });
  return { get, answer: (v: unknown) => answer(v) };
};
const locked = () => Promise.reject(new Error('interaction not allowed'));
let change: (s: string) => void = () => {};
const remove = jest.fn();
const setState = (s: string) => Object.defineProperty(AppState, 'currentState', { get: () => s, configurable: true });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  setState('active');
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, f) => { change = f as (s: string) => void; return { remove } as never; });
});
afterEach(() => { jest.useRealTimers(); });

it('keeps loading through failed reads, then hands over the session', async () => {
  const get = jest.fn(locked);
  const done = jest.fn();
  loadFirstSession(get, nothing, done);
  await jest.advanceTimersByTimeAsync(RETRY_MS);
  expect(get).toHaveBeenCalledTimes(2);
  expect(done).not.toHaveBeenCalled();
  get.mockImplementation(() => Promise.resolve({ data: { session } }) as never);
  await jest.advanceTimersByTimeAsync(RETRY_MS);
  expect(done.mock.calls).toEqual([[session]]);
  expect(remove).toHaveBeenCalled();
});

it.each([
  ['no error', { data: { session: null }, error: null }, stored],
  ['a refused refresh', { data: { session: null }, error: Object.assign(new Error('refused'), { name: 'AuthApiError' }) }, stored],
  ['a network failure with nothing stored', offline, nothing],
])('no session with %s is signed out at once', async (_n, answer, read) => {
  const done = jest.fn();
  loadFirstSession<typeof session>(() => Promise.resolve(answer), read, done);
  await jest.advanceTimersByTimeAsync(0);
  expect(done.mock.calls).toEqual([[null]]);
  expect(jest.getTimerCount()).toBe(0);
});

it('a network failure hands over the stored session at once', async () => {
  const done = jest.fn();
  loadFirstSession<typeof session>(() => Promise.resolve(offline), stored, done);
  await jest.advanceTimersByTimeAsync(0);
  expect(done.mock.calls).toEqual([[session]]);
  expect(jest.getTimerCount()).toBe(0);
});

it('does not wait for a slow getSession when a session is stored, and ignores its later answer', async () => {
  const slow = pending();
  const done = jest.fn();
  loadFirstSession<typeof session>(slow.get, stored, done);
  await jest.advanceTimersByTimeAsync(SLOW_MS - 1);
  expect(done).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  expect(done.mock.calls).toEqual([[session]]);
  slow.answer(offline);
  await jest.advanceTimersByTimeAsync(0);
  expect(done).toHaveBeenCalledTimes(1);
});

it('waits for a slow getSession when nothing is stored', async () => {
  const slow = pending();
  const done = jest.fn();
  loadFirstSession<typeof session>(slow.get, nothing, done);
  await jest.advanceTimersByTimeAsync(SLOW_MS * 5);
  expect(done).not.toHaveBeenCalled();
  slow.answer(offline);
  await jest.advanceTimersByTimeAsync(0);
  expect(done.mock.calls).toEqual([[null]]);
});

it('a storage read that throws while waiting is retried, not signed out', async () => {
  const slow = pending();
  const read = jest.fn(locked);
  const done = jest.fn();
  loadFirstSession<typeof session>(slow.get, read, done);
  await jest.advanceTimersByTimeAsync(SLOW_MS);
  expect(done).not.toHaveBeenCalled();
  read.mockImplementation(stored as never);
  await jest.advanceTimersByTimeAsync(RETRY_MS + SLOW_MS);
  expect(done.mock.calls).toEqual([[session]]);
});

it('stopped while waiting (an auth event came first), it never calls done', async () => {
  const slow = pending();
  const done = jest.fn();
  const stop = loadFirstSession<typeof session>(slow.get, stored, done);
  stop();
  await jest.advanceTimersByTimeAsync(SLOW_MS);
  slow.answer(offline);
  await jest.advanceTimersByTimeAsync(0);
  expect(done).not.toHaveBeenCalled();
});

describe.each([
  ['my-couple', () => fetchMyCouple('u')],
  ['my-profile', () => fetchMyProfile('u')],
  ['ended-couple', () => fetchEndedCouple()],
])('%s query', (_n, query) => {
  it('throws without a session and sends nothing', async () => {
    mockGetSession.mockResolvedValue(offline);
    await expect(query()).rejects.toThrow('NO_SESSION');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('throws when getSession is slow', async () => {
    mockGetSession.mockReturnValue(new Promise(() => {}));
    const failed = expect(query()).rejects.toThrow('NO_SESSION');
    await jest.advanceTimersByTimeAsync(SLOW_MS);
    await failed;
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('asks the server with a session', async () => {
    mockGetSession.mockResolvedValue({ data: { session } });
    await expect(query()).resolves.toBeNull();
    expect(mockRequest).toHaveBeenCalled();
  });
});

it('gives up after the limit and reports it once, with no user data', async () => {
  const get = jest.fn(locked);
  const done = jest.fn();
  loadFirstSession(get, nothing, done);
  await jest.advanceTimersByTimeAsync(RETRY_MS * (MAX_ACTIVE_TRIES + 5));
  expect(get).toHaveBeenCalledTimes(MAX_ACTIVE_TRIES);
  expect(done.mock.calls).toEqual([[null]]);
  expect(mockSentry.mock.calls).toEqual([['session storage unreadable', 'warning']]);
});

it('waits in the background and retries on becoming active', async () => {
  setState('background');
  const get = jest.fn(locked);
  const done = jest.fn();
  loadFirstSession(get, nothing, done);
  await jest.advanceTimersByTimeAsync(RETRY_MS * (MAX_ACTIVE_TRIES + 5));
  expect(get).toHaveBeenCalledTimes(1);
  expect(done).not.toHaveBeenCalled();
  get.mockImplementation(() => Promise.resolve({ data: { session } }) as never);
  setState('active');
  change('active');
  await jest.advanceTimersByTimeAsync(0);
  expect(done.mock.calls).toEqual([[session]]);
});

it('stopping ends the retries', async () => {
  const get = jest.fn(locked);
  const done = jest.fn();
  const stop = loadFirstSession(get, nothing, done);
  await jest.advanceTimersByTimeAsync(0);
  stop();
  await jest.advanceTimersByTimeAsync(RETRY_MS * 3);
  change('active');
  expect(get).toHaveBeenCalledTimes(1);
  expect(done).not.toHaveBeenCalled();
  expect(remove).toHaveBeenCalled();
});

describe('after giving up', () => {
  const giveUp = async () => {
    const get = jest.fn(locked);
    const done = jest.fn();
    const stop = loadFirstSession(get as never, nothing, done);
    await jest.advanceTimersByTimeAsync(RETRY_MS * MAX_ACTIVE_TRIES);
    expect(done.mock.calls).toEqual([[null]]);
    return { get, done, stop };
  };
  const readable = (s: unknown) => () => Promise.resolve({ data: { session: s } }) as never;

  it('recovers when storage becomes readable, then stops', async () => {
    const { get, done } = await giveUp();
    get.mockImplementation(readable(session));
    await jest.advanceTimersByTimeAsync(LATE_RETRY_MS);
    expect(done.mock.calls).toEqual([[null], [session]]);
    expect(remove).toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('recovers on coming back to the front', async () => {
    const { get, done } = await giveUp();
    get.mockImplementation(readable(session));
    change('active');
    await jest.advanceTimersByTimeAsync(0);
    expect(done.mock.calls).toEqual([[null], [session]]);
  });

  it('readable and really signed out: says nothing more', async () => {
    const { get, done } = await giveUp();
    get.mockImplementation(readable(null));
    await jest.advanceTimersByTimeAsync(LATE_RETRY_MS);
    expect(done).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('a sign-in or sign-out (stop) ends it, and failures are reported once', async () => {
    const { get, done, stop } = await giveUp();
    await jest.advanceTimersByTimeAsync(LATE_RETRY_MS * 3);
    expect(mockSentry).toHaveBeenCalledTimes(1);
    stop();
    get.mockImplementation(readable(session));
    change('active');
    await jest.advanceTimersByTimeAsync(LATE_RETRY_MS);
    expect(done).toHaveBeenCalledTimes(1);
  });
});
