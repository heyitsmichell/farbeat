import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { useReleasedExit } from '../src/lib/useReleasedExit';

const mockDispatch = jest.fn();
let mockPrevent = false;
let mockBlocked: (e: { data: { action: unknown } }) => void;
jest.mock('expo-router', () => ({
  useNavigation: () => ({ dispatch: mockDispatch }),
  usePreventRemove: (on: boolean, cb: typeof mockBlocked) => { mockPrevent = on; mockBlocked = cb; },
}));

function mount(dirty: boolean, onBlocked: (discard: () => void) => void) {
  const out = {} as { leave: (go: () => void) => void };
  function Probe() { out.leave = useReleasedExit(dirty, onBlocked); return null; }
  act(() => { create(createElement(Probe)); });
  return out;
}

beforeEach(() => { jest.useFakeTimers(); mockDispatch.mockClear(); });
afterEach(() => { jest.useRealTimers(); });

it('turns prevention off before leaving', () => {
  const h = mount(true, () => {});
  expect(mockPrevent).toBe(true);
  const seen: boolean[] = [];
  act(() => h.leave(() => seen.push(mockPrevent)));
  act(() => { jest.runAllTimers(); });
  expect(seen).toEqual([false]);
});

it('keeps the blocked action for Discard and never dispatches from the callback itself', () => {
  let discard = () => {};
  mount(true, (d) => { discard = d; });
  const action = { type: 'GO_BACK' };
  act(() => mockBlocked({ data: { action } }));
  expect(mockDispatch).not.toHaveBeenCalled();
  act(() => discard());
  expect(mockPrevent).toBe(false);
  act(() => { jest.runAllTimers(); });
  expect(mockDispatch).toHaveBeenCalledTimes(1);
  expect(mockDispatch).toHaveBeenCalledWith(action);
});

it('does not guard when nothing changed', () => {
  const h = mount(false, () => {});
  expect(mockPrevent).toBe(false);
  const go = jest.fn();
  act(() => h.leave(go));
  act(() => { jest.runAllTimers(); });
  expect(go).toHaveBeenCalledTimes(1);
});
