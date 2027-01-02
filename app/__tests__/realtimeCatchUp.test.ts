// QA-P2-383: after a lost connection the app must load what the live channel missed, without a burst of requests.
const mockStatus: { current: ((s: string) => void) | null } = { current: null };
jest.mock('../src/lib/supabase', () => {
  const channel = {
    on: () => channel,
    subscribe: (cb: (s: string) => void) => { mockStatus.current = cb; return channel; },
    presenceState: () => ({}), track: async () => {}, untrack: async () => {},
  };
  return { supabase: { realtime: { setAuth: async () => {} }, channel: () => channel, removeChannel: () => {} } };
});

import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { EVENTS, keysFor, liveKeys, qk, subscribeCouple } from '../src/sync/realtime';
import { CATCH_UP_GAP_MS } from '../src/sync/catchUp';

const C = 'c1';
let qc: QueryClient;
let stops: (() => void)[] = [];
const status = (s: string) => mockStatus.current!(s);
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);

/** A query that is on screen; returns its loader. */
function onScreen(queryKey: readonly unknown[], load: () => unknown = () => 1) {
  const queryFn = jest.fn(async () => load());
  stops.push(new QueryObserver(qc, { queryKey, queryFn, staleTime: 30_000 }).subscribe(() => {}));
  return queryFn;
}
async function dropAndReturn(msDown = 47_000) { status('CHANNEL_ERROR'); await pass(msDown); status('SUBSCRIBED'); await pass(1); }

beforeEach(() => { jest.useFakeTimers(); qc = new QueryClient(); stops = []; });
afterEach(() => { stops.forEach((s) => s()); qc.clear(); jest.useRealTimers(); });

test('the partner mood that changed while the connection was lost shows when it is back', async () => {
  let mood = 'happy';
  onScreen(qk.vibes(C), () => mood);
  stops.push(subscribeCouple(C, qc, undefined, 'me'));
  status('SUBSCRIBED'); await pass(1);
  status('CHANNEL_ERROR');
  mood = 'busy'; // its broadcast never arrives
  await pass(47_000);
  expect(qc.getQueryData(qk.vibes(C))).toBe('happy');
  status('SUBSCRIBED'); await pass(1);
  expect(qc.getQueryData(qk.vibes(C))).toBe('busy');
});

test('the first join loads nothing twice', async () => {
  const load = onScreen(qk.vibes(C));
  stops.push(subscribeCouple(C, qc));
  await pass(500);
  status('SUBSCRIBED'); await pass(CATCH_UP_GAP_MS * 2);
  expect(load).toHaveBeenCalledTimes(1);
});

test('a first join that only works after a failed try does load what was missed', async () => {
  const load = onScreen(qk.vibes(C));
  stops.push(subscribeCouple(C, qc));
  await pass(1); status('TIMED_OUT'); await pass(20_000);
  status('SUBSCRIBED'); await pass(1);
  expect(load).toHaveBeenCalledTimes(2);
});

test('one request per query on screen; what is not on screen waits until it is opened; other data is left alone', async () => {
  const vibes = onScreen(qk.vibes(C));
  const profile = onScreen(['my-profile', 'me']);
  const couple = onScreen(['my-couple', 'me']);
  const other = onScreen(['app-config']);
  const otherCouple = onScreen(qk.vibes('c2'));
  const closed = onScreen(qk.letters(C)); stops.pop()!();
  stops.push(subscribeCouple(C, qc));
  status('SUBSCRIBED'); await pass(1);
  await dropAndReturn();
  expect([vibes, profile, couple].map((f) => f.mock.calls.length)).toEqual([2, 2, 2]);
  expect([other, otherCouple, closed].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  expect(qc.getQueryState(qk.letters(C))?.isInvalidated).toBe(true);
});

test('a connection that keeps coming and going loads at most once per gap, and ends up to date', async () => {
  let mood = 0;
  const load = onScreen(qk.vibes(C), () => mood);
  stops.push(subscribeCouple(C, qc));
  status('SUBSCRIBED'); await pass(1);
  for (let i = 1; i <= 8; i++) { mood = i; status('CHANNEL_ERROR'); await pass(500); status('SUBSCRIBED'); await pass(500); } // 8 drops in 8 s
  expect(load).toHaveBeenCalledTimes(2);
  await pass(CATCH_UP_GAP_MS);
  expect(load).toHaveBeenCalledTimes(3);
  expect(qc.getQueryData(qk.vibes(C))).toBe(8);
  await pass(CATCH_UP_GAP_MS * 3);
  expect(load).toHaveBeenCalledTimes(3);
});

test('a waiting load is not put off by something that changed on this phone meanwhile', async () => {
  let mood = 'happy';
  const load = onScreen(qk.vibes(C), () => mood);
  stops.push(subscribeCouple(C, qc));
  status('SUBSCRIBED'); await pass(1);
  await dropAndReturn(100);
  status('CHANNEL_ERROR'); mood = 'busy'; await pass(100); status('SUBSCRIBED'); // waits for the gap
  await pass(1000);
  qc.setQueryData(qk.vibes(C), 'happy'); // e.g. my own tap, written over what was there
  await pass(CATCH_UP_GAP_MS);
  expect(load).toHaveBeenCalledTimes(3);
  expect(qc.getQueryData(qk.vibes(C))).toBe('busy');
});

test('nothing loads after leaving the couple', async () => {
  const load = onScreen(qk.vibes(C));
  const stop = subscribeCouple(C, qc);
  status('SUBSCRIBED'); await pass(1);
  await dropAndReturn(100);
  await dropAndReturn(100);
  stop(); status('CLOSED');
  await pass(CATCH_UP_GAP_MS * 2);
  expect(load).toHaveBeenCalledTimes(2);
});

test('every key that an event refreshes is covered', () => {
  const live = liveKeys(C).map((k) => JSON.stringify(k));
  for (const e of EVENTS) for (const k of keysFor(e, C)) expect(live).toContain(JSON.stringify(k));
  expect(live).toContain(JSON.stringify(qk.togetherDays(C)));
  expect(live).toContain(JSON.stringify(qk.game(C, 'g').slice(0, 2)));
  expect(live).toContain(JSON.stringify(qk.gameMoves(C, 'g').slice(0, 2)));
  expect(new Set(live).size).toBe(live.length);
});
