// The real SheetModal, told to close before a page change.
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SheetModal } from '../src/components/SheetModal';
import { closeAllSheets, holdSheets, releaseSheets, sheetsUp } from '../src/lib/sheetMotion';

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  Easing: { in: (e: unknown) => e, out: (e: unknown) => e, cubic: 0 },
  useAnimatedStyle: () => ({}),
  useReducedMotion: () => false,
  useSharedValue: (value: unknown) => ({ value }),
  withTiming: (v: unknown) => v,
}));
jest.mock('../src/components/KeyboardAvoid', () => ({ KeyboardAvoid: 'KeyboardAvoid' }));

const onClose = jest.fn();
const onClosed = jest.fn();
let tree: ReactTestRenderer;
const el = (visible: boolean, dismissable = true) => createElement(SheetModal, { visible, onClose, onClosed, dismissable, children: null });
const render = (visible: boolean, dismissable?: boolean) => act(() => {
  if (tree) tree.update(el(visible, dismissable)); else tree = create(el(visible, dismissable));
});
const wait = () => act(() => { jest.advanceTimersByTime(1000); });

beforeEach(() => { jest.useFakeTimers(); onClose.mockClear(); onClosed.mockClear(); });
afterEach(() => { act(() => tree.unmount()); tree = undefined as never; releaseSheets(); jest.useRealTimers(); });

it('is up until really gone, and calls onClosed when the owner closed it', () => {
  render(true);
  expect(sheetsUp()).toBe(1);
  render(false);
  expect(sheetsUp()).toBe(1);
  wait(); wait();
  expect(sheetsUp()).toBe(0);
  expect(onClosed).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});

it('closes even when busy, tells the owner only once gone, and runs no onClosed', () => {
  render(true, false);
  act(() => closeAllSheets());
  expect(onClose).not.toHaveBeenCalled();
  wait(); wait();
  expect(sheetsUp()).toBe(0);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onClosed).not.toHaveBeenCalled();
});

it('does not pop back up when the flag is cleared and the owner still says open; a later open is normal', () => {
  render(true);
  act(() => closeAllSheets());
  wait(); wait();
  act(() => releaseSheets());
  wait();
  expect(sheetsUp()).toBe(0);
  render(false);
  render(true);
  expect(sheetsUp()).toBe(1);
  render(false);
  wait(); wait();
  expect(onClosed).toHaveBeenCalledTimes(1);
});

it('runs no onClosed for a sheet the owner was already closing', () => {
  render(true);
  render(false);
  act(() => closeAllSheets());
  wait(); wait();
  expect(onClosed).not.toHaveBeenCalled();
});

it('does not come up while everything has to close', () => {
  act(() => closeAllSheets());
  render(true);
  expect(sheetsUp()).toBe(0);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('waits while the app is locked, and comes up afterwards without being told off', () => {
  act(() => holdSheets(true));
  render(true);
  expect(sheetsUp()).toBe(0);
  expect(onClose).not.toHaveBeenCalled();
  act(() => holdSheets(false));
  expect(sheetsUp()).toBe(1);
});

