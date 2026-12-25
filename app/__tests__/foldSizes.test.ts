jest.mock('expo-widgets', () => ({ createLiveActivity: () => ({ getInstances: () => [] }), addPushToStartTokenListener: jest.fn() }));
jest.mock('@expo/ui/swift-ui', () => ({}));
jest.mock('@expo/ui/swift-ui/modifiers', () => new Proxy({}, { get: () => () => ({}) }));
jest.mock('../src/lib/mmkv', () => ({ prefs: { getString: jest.fn(), getBool: jest.fn(), set: jest.fn() }, storage: { getString: jest.fn(), getBoolean: jest.fn(), set: jest.fn(), addOnValueChangedListener: () => ({ remove: () => {} }) } }));
import { createElement } from 'react';
import { Switch, Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import { swipeCardFit } from '../src/lib/dates';
import { visitTwoPanes } from '../src/lib/twoPane';
import { SwitchRow } from '../src/components/SwitchRow';
import { visitActivityRunning } from '../src/widgets/VisitLiveActivity';

test('visit pages use two panes when expanded or book, one column at large text', () => {
  expect(visitTwoPanes(true, false, 1)).toBe(true);
  expect(visitTwoPanes(false, true, 1.3)).toBe(true);
  expect(visitTwoPanes(false, false, 1)).toBe(false);
  expect(visitTwoPanes(true, true, 1.35)).toBe(false);
});

test('the swipe card shrinks into the free height', () => {
  expect(swipeCardFit(600, false)).toEqual({ minHeight: 360, artWidth: 260 });
  expect(swipeCardFit(600, true)).toEqual({ minHeight: 440, artWidth: 260 });
  expect(swipeCardFit(310, false)).toEqual({ minHeight: 310, artWidth: 150 });
  expect(swipeCardFit(200, false)).toEqual({ minHeight: 200, artWidth: 0 });
  // Taller words leave less for the drawing, even in a tall space.
  expect(swipeCardFit(400, true, 280)).toEqual({ minHeight: 400, artWidth: 200 });
  expect(swipeCardFit(400, true, 360)).toEqual({ minHeight: 400, artWidth: 0 });
});

test('a visit Live Activity counts as running only when iOS lists one', () => {
  expect(visitActivityRunning({ getInstances: () => [{}] })).toBe(true);
  expect(visitActivityRunning({ getInstances: () => [] })).toBe(false);
  expect(visitActivityRunning(null)).toBe(false);
  expect(visitActivityRunning({ getInstances: () => { throw new Error('x'); } })).toBe(false);
});

test('a switch row is one switch that toggles once', () => {
  const onChange = jest.fn();
  let r!: ReturnType<typeof create>;
  act(() => { r = create(createElement(SwitchRow, { label: 'Calm', hint: 'Less motion', value: false, onChange, children: createElement(Text, null, 'Calm') })); });
  const row = r.root.findAll((n) => n.props.accessibilityRole === 'switch' && !!n.props.onPress)[0];
  expect(row.props).toMatchObject({ accessibilityRole: 'switch', accessibilityLabel: 'Calm', accessibilityHint: 'Less motion', accessibilityState: { checked: false, disabled: false } });
  expect(r.root.findByType(Switch).props.onValueChange).toBeUndefined();
  act(() => { row.props.onPress(); });
  expect(onChange.mock.calls).toEqual([[true]]);
});
