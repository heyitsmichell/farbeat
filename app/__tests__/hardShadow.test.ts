jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: { View },
    FadeInDown: {},
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => false,
    useSharedValue: (value: number) => ({ value }),
    withRepeat: (value: unknown) => value,
    withSequence: (...values: unknown[]) => values[0],
    withSpring: (value: unknown) => value,
    withTiming: (value: unknown) => value,
  };
});
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {}, mode: 'dark' }) }));

import React from 'react';
import { HardShadow } from '../src/ui';

function Child() {
  return null;
}

test('HardShadow leaves touches to its child instead of its decorative wrapper', () => {
  const child = React.createElement(Child);
  const wrapper = HardShadow({ color: '#000', radius: 8, children: child });
  const children = React.Children.toArray(wrapper.props.children) as React.ReactElement<{ pointerEvents?: string }>[];

  expect(wrapper.props.pointerEvents).toBe('box-none');
  expect(children[0].props.pointerEvents).toBe('none');
  expect(children[1].type).toBe(Child);
});
