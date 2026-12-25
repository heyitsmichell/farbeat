import { createElement } from 'react';
import { AppState, Platform } from 'react-native';
import { act, create } from 'react-test-renderer';
import { ENDED_WITHIN_S, REPAINT_AFTER_MS, useRepaintFrame } from '../src/lib/useRepaintFrame';

function fake(at: number, playing = false, duration = 10) {
  const seeks: number[] = [];
  const player = { duration, playing, pause: jest.fn(), get currentTime() { return at; }, set currentTime(t: number) { at = t; seeks.push(Math.round(t * 100) / 100); } };
  return { player, seeks };
}
const Page = ({ player, layout }: { player: any; layout: string }) => { useRepaintFrame(player, layout); return null; };
function fold(player: unknown, times = 1) {
  let r!: ReturnType<typeof create>;
  act(() => { r = create(createElement(Page, { player, layout: 'side' })); });
  act(() => { jest.advanceTimersByTime(REPAINT_AFTER_MS); });
  for (let i = 0; i < times; i++) {
    act(() => { r.update(createElement(Page, { player, layout: i % 2 ? 'side' : 'table' })); });
    act(() => { jest.advanceTimersByTime(REPAINT_AFTER_MS); });
  }
}

const wait = (ms = REPAINT_AFTER_MS) => act(() => { jest.advanceTimersByTime(ms); });
const listeners = new Set<(s: string) => void>();
const appState = (s: string) => act(() => { (AppState as any).currentState = s; listeners.forEach((f) => f(s)); });
function mount(player: unknown) {
  let r!: ReturnType<typeof create>;
  act(() => { r = create(createElement(Page, { player, layout: 'side' })); });
  return r;
}

const os = Platform.OS;
const state = AppState.currentState;
beforeAll(() => { jest.useFakeTimers(); });
beforeEach(() => {
  Platform.OS = 'android';
  (AppState as any).currentState = 'active';
  listeners.clear();
  jest.spyOn(AppState, 'addEventListener').mockClear().mockImplementation((_, f: any) => {
    listeners.add(f);
    return { remove: () => { listeners.delete(f); } } as any;
  });
});
// Pages from earlier tests stay mounted, so drop their timers.
afterEach(() => { jest.clearAllTimers(); jest.restoreAllMocks(); });
afterAll(() => { jest.useRealTimers(); Platform.OS = os; (AppState as any).currentState = state; });

test('each fold of a paused video seeks a hair aside or back, without drifting', () => {
  const { player, seeks } = fake(4);
  fold(player, 5);
  expect(seeks).toEqual([4.03, 4, 4.03, 4, 4.03]);
  expect(player.pause).not.toHaveBeenCalled();
});

test('a pause just short of the end is not pushed into it', () => {
  const { player, seeks } = fake(9.48);
  fold(player, 2);
  expect(seeks).toEqual([9.45, 9.48]);
  expect(player.pause).not.toHaveBeenCalled();
});

test('a finished video moves on every fold and stays ended and paused', () => {
  const { player, seeks } = fake(10);
  fold(player, 3);
  expect(player.pause).toHaveBeenCalledTimes(3);
  expect(seeks).toEqual([9.6, 9.57, 9.6]);
  expect(seeks.every((t) => t >= player.duration - ENDED_WITHIN_S)).toBe(true);
  expect(seeks.every((t) => player.duration - t >= 0.35)).toBe(true);
});

test('playback is left alone', () => {
  const { player, seeks } = fake(4, true);
  fold(player);
  appState('active');
  wait();
  expect(seeks).toEqual([]);
});

test('waking repaints an ended clip with no size change', () => {
  const { player, seeks } = fake(10);
  mount(player);
  appState('background');
  appState('active');
  wait();
  expect(player.pause).toHaveBeenCalledTimes(1);
  expect(seeks).toEqual([9.6]);
});

test('several wakes in a row each seek somewhere new', () => {
  const { player, seeks } = fake(4);
  mount(player);
  for (let i = 0; i < 3; i++) {
    appState('background');
    appState('active');
    wait();
  }
  expect(seeks).toEqual([4.03, 4, 4.03]);
});

test('a size change then waking within the delay seeks once, after the last of the two', () => {
  const { player, seeks } = fake(4);
  const r = mount(player);
  act(() => { r.update(createElement(Page, { player, layout: 'table' })); });
  wait(REPAINT_AFTER_MS - 100);
  appState('active');
  wait(REPAINT_AFTER_MS - 1);
  expect(seeks).toEqual([]);
  wait(1);
  wait();
  expect(seeks).toEqual([4.03]);
});

test('no seek while in the background, and waking then does it', () => {
  const { player, seeks } = fake(4);
  const r = mount(player);
  act(() => { r.update(createElement(Page, { player, layout: 'table' })); });
  appState('background');
  wait();
  expect(seeks).toEqual([]);
  appState('active');
  wait();
  expect(seeks).toEqual([4.03]);
});

test('unmount and a new player remove the old listener and timer', () => {
  const a = fake(4);
  const b = fake(6);
  const r = mount(a.player);
  appState('active');
  act(() => { r.update(createElement(Page, { player: b.player, layout: 'side' })); });
  expect(listeners.size).toBe(1);
  wait();
  expect(a.seeks).toEqual([]);
  appState('active');
  act(() => { r.unmount(); });
  expect(listeners.size).toBe(0);
  wait();
  expect(b.seeks).toEqual([]);
});

function wakes(player: unknown, times: number) {
  mount(player);
  for (let i = 0; i < times; i++) {
    appState('background');
    appState('active');
    wait();
  }
}

test('five wakes of an ended clip take turns and stay counted as ended', () => {
  const { player, seeks } = fake(6, false, 6);
  wakes(player, 5);
  expect(seeks).toEqual([5.6, 5.57, 5.6, 5.57, 5.6]);
  expect(seeks.every((t) => t >= player.duration - ENDED_WITHIN_S && player.duration - t >= 0.35)).toBe(true);
});

test('a clip paused 0.45 s before the end is treated as ended', () => {
  const { player, seeks } = fake(9.55);
  wakes(player, 1);
  expect(player.pause).toHaveBeenCalledTimes(1);
  expect(seeks).toEqual([9.6]);
});

test('a very short clip never gets a negative seek and keeps taking turns', () => {
  const { player, seeks } = fake(0.3, false, 0.3);
  wakes(player, 4);
  expect(seeks).toEqual([0.03, 0, 0.03, 0]);
});

test('a short clip paused at its start is not stuck there', () => {
  const { player, seeks } = fake(0, false, 0.52);
  wakes(player, 3);
  expect(seeks).toEqual([0.03, 0.12, 0.09]);
});

test.each(['ios', 'web'] as const)('%s adds no listener and never seeks', (name) => {
  Platform.OS = name;
  const { player, seeks } = fake(10);
  fold(player, 2);
  expect(AppState.addEventListener).not.toHaveBeenCalled();
  expect(seeks).toEqual([]);
});
