// QA-P2-269: an unreadable Keychain at app start is not "signed out".
import { AppState } from 'react-native';
import { loadFirstSession, MAX_ACTIVE_TRIES, RETRY_MS } from '../src/lib/firstSession';

const mockSentry = jest.fn();
jest.mock('@sentry/react-native', () => ({ captureMessage: (...a: unknown[]) => mockSentry(...a) }));

const session = { user: { id: 'u' } };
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
  loadFirstSession(get, done);
  await jest.advanceTimersByTimeAsync(RETRY_MS);
  expect(get).toHaveBeenCalledTimes(2);
  expect(done).not.toHaveBeenCalled();
  get.mockImplementation(() => Promise.resolve({ data: { session } }) as never);
  await jest.advanceTimersByTimeAsync(RETRY_MS);
  expect(done.mock.calls).toEqual([[session]]);
  expect(remove).toHaveBeenCalled();
});

it('a resolved null session is signed out at once', async () => {
  const done = jest.fn();
  loadFirstSession(() => Promise.resolve({ data: { session: null }, error: new Error('refresh') }), done);
  await jest.advanceTimersByTimeAsync(0);
  expect(done.mock.calls).toEqual([[null]]);
  expect(jest.getTimerCount()).toBe(0);
});

it('gives up after the limit and reports it once, with no user data', async () => {
  const get = jest.fn(locked);
  const done = jest.fn();
  loadFirstSession(get, done);
  await jest.advanceTimersByTimeAsync(RETRY_MS * (MAX_ACTIVE_TRIES + 5));
  expect(get).toHaveBeenCalledTimes(MAX_ACTIVE_TRIES);
  expect(done.mock.calls).toEqual([[null]]);
  expect(mockSentry.mock.calls).toEqual([['session storage unreadable', 'warning']]);
});

it('waits in the background and retries on becoming active', async () => {
  setState('background');
  const get = jest.fn(locked);
  const done = jest.fn();
  loadFirstSession(get, done);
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
  const stop = loadFirstSession(get, done);
  await jest.advanceTimersByTimeAsync(0);
  stop();
  await jest.advanceTimersByTimeAsync(RETRY_MS * 3);
  change('active');
  expect(get).toHaveBeenCalledTimes(1);
  expect(done).not.toHaveBeenCalled();
  expect(remove).toHaveBeenCalled();
});
