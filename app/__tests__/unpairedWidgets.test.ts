// The widgets forget the old partner once there is no active couple, and only when the couple query succeeded.
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useClearWidgetsWhenUnpaired } from '../src/lib/useUnpairedWidgets';

const mockClear = jest.fn(async () => {});
jest.mock('../src/widgets/credentials', () => ({ clearWidgetCredentialsEverywhere: () => mockClear() }));

type Args = Parameters<typeof useClearWidgetsWhenUnpaired>;
function Probe({ args }: { args: Args }) { useClearWidgetsWhenUnpaired(...args); return null; }
let tree: ReactTestRenderer;
const render = (...args: Args) => act(() => {
  const el = createElement(Probe, { args });
  if (tree) tree.update(el); else tree = create(el);
});
const couple = (status: string) => ({ couple: { status } });

beforeEach(() => { mockClear.mockClear(); });
afterEach(() => { act(() => tree.unmount()); tree = undefined as never; });

it.each([['pending', couple('pending')], ['archived', couple('archived')], ['no couple', null]])('clears for %s', (_, pair) => {
  render('u', true, pair);
  expect(mockClear).toHaveBeenCalledTimes(1);
});

it('never clears while loading, on an error, signed out or paired', () => {
  render('u', false, undefined);
  render('u', false, null); // an error with cached data
  render('u', false, couple('pending'));
  render(undefined, true, null);
  render('u', true, couple('active'));
  expect(mockClear).not.toHaveBeenCalled();
});

it('clears once per change, not on every render', () => {
  render('u', true, couple('active'));
  render('u', true, null);
  render('u', true, couple('pending'));
  render('u', true, couple('pending'));
  expect(mockClear).toHaveBeenCalledTimes(1);
  render('u', true, couple('active'));
  render('u', true, couple('pending'));
  expect(mockClear).toHaveBeenCalledTimes(2);
});
