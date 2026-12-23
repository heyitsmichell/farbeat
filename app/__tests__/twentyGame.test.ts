jest.mock('../src/lib/errors', () => ({ friendlyError: (reason: unknown) => String(reason) }));
jest.mock('../src/theme/haptics', () => ({ haptics: { vibeSent: jest.fn(), gentleFailure: jest.fn() } }));
jest.mock('../src/theme/useTheme', () => ({
  useTheme: () => ({ c: { text: '#222', warning: '#900', border: '#ddd', surface: '#fff', surfaceAlt: '#fafafa', primary: '#c25', link: '#25c', bg: '#fff', glow: '#fee' } }),
}));
jest.mock('../src/i18n', () => {
  const translations: Record<string, string> = {
    'twenty.back': 'Back',
    'twenty.no': 'No',
    'twenty.sortOf': 'Sort of',
    'twenty.yes': 'Yes',
    'twenty.yesThatsIt': "Yes, that's it",
  };
  const t = (key: string, params?: Record<string, unknown>) => key === 'twenty.waitingQuestionNamed'
    ? `Waiting for ${String(params?.name)}'s next question`
    : translations[key] ?? key;
  return { useT: () => t };
});
jest.mock('../src/components/KeyboardAvoid', () => {
  const React = require('react');
  return {
    KeyboardAvoid: ({ children }: { children: import('react').ReactNode }) => React.createElement(React.Fragment, null, children),
    scrollToEndWhenKeyboardUp: () => jest.fn(),
  };
});
jest.mock('../src/components/TwoPane', () => ({
  TwoPane: ({ left, right }: { left: import('react').ReactNode; right: import('react').ReactNode }) => {
    const React = require('react');
    return React.createElement(React.Fragment, null, left, right);
  },
}));
jest.mock('../src/ui', () => {
  const React = require('react');
  const { Pressable, Text } = require('react-native');
  const label = ({ children }: { children: import('react').ReactNode }) => React.createElement(Text, null, children);
  const button = ({ title, onPress, disabled }: { title: string; onPress?: () => void; disabled?: boolean }) =>
    React.createElement(Pressable, { accessibilityRole: 'button', accessibilityLabel: title, onPress, disabled }, React.createElement(Text, null, title));
  const pressableScale = ({ children, onPress, accessibilityLabel, disabled }: { children: import('react').ReactNode; onPress?: () => void; accessibilityLabel?: string; disabled?: boolean }) =>
    React.createElement(Pressable, { accessibilityRole: 'button', accessibilityLabel, onPress, disabled }, children);
  return { Body: label, H1: label, Button: button, PressableScale: pressableScale };
});

import React from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { TwentyGame, type TwentyGameProps } from '../src/components/games/TwentyGame';

describe('TwentyGame', () => {
  it('shows waiting feedback after a successful answer until the pending prompt advances', async () => {
    const onMove = jest.fn(async () => ({ accepted: true }));
    const props: TwentyGameProps = {
      game: {
        id: 'game-1',
        status: 'open',
        turn_user: 'me',
        state: { holder: 'me', mode: 'any', asked: 1, phase: 'answer', pending: { text: 'Is it round?', guess: false } },
        result: null,
      },
      moves: [],
      secret: null,
      myId: 'me',
      partnerName: 'Sam',
      wide: false,
      onMove,
      onPlayAgain: jest.fn(),
      onBack: jest.fn(),
    };
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(React.createElement(TwentyGame, props)); });
    const yesButton = tree.root.findByProps({ accessibilityLabel: 'Yes' });
    await act(async () => {
      yesButton.props.onPress();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(onMove).toHaveBeenCalledWith('answer', { answer: 'yes' });
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Yes' })).toHaveLength(0);
    expect(tree.root.findAllByType(Text).map((node) => node.props.children).join(' ')).toContain("Waiting for Sam's next question");

    await act(async () => {
      tree.update(React.createElement(TwentyGame, { ...props, game: { ...props.game, state: { ...props.game.state, asked: 2, pending: { text: 'Is it alive?', guess: true } } } }));
    });
    expect(tree.root.findByProps({ accessibilityLabel: "Yes, that's it" })).toBeTruthy();
  });

  it('swaps the waiting heading while checking, and keeps inputs and answer buttons', async () => {
    const base: TwentyGameProps = {
      game: { id: 'game-2', status: 'open', turn_user: 'sam', state: { holder: 'me', mode: 'any', asked: 1, phase: 'ask', pending: null }, result: null },
      moves: [], secret: null, myId: 'me', partnerName: 'Sam', wide: false, checking: true,
      onMove: jest.fn(async () => ({})), onPlayAgain: jest.fn(), onBack: jest.fn(),
    };
    const text = () => tree.root.findAllByType(Text).map((node) => node.props.children).join(' ');
    let tree!: ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(React.createElement(TwentyGame, base)); });
    expect(text()).toContain('games.checkingMoves');
    expect(text()).not.toContain('Waiting for');

    await act(async () => { tree.update(React.createElement(TwentyGame, { ...base, checking: false })); });
    expect(text()).toContain("Waiting for Sam's next question");

    await act(async () => { tree.update(React.createElement(TwentyGame, { ...base, myId: 'asker' })); });
    expect(tree.root.findByType(TextInput)).toBeTruthy();

    await act(async () => { tree.update(React.createElement(TwentyGame, { ...base, game: { ...base.game, state: { ...base.game.state, phase: 'answer', pending: { text: 'Is it round?', guess: false } } } })); });
    expect(tree.root.findByProps({ accessibilityLabel: 'Yes' })).toBeTruthy();
  });
});
