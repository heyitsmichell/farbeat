import { createElement as h } from 'react';
import { TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { PasswordField } from '../src/components/PasswordField';

jest.mock('lucide-react-native', () => ({ Eye: () => null, EyeOff: () => null }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: { textMuted: '#777' }, mode: 'light' }) }));
jest.mock('../src/i18n', () => ({ useT: () => (k: string) => k }));

it('names an empty field, unless the page already does', () => {
  const props = { value: '', onChangeText: () => {}, kind: 'new' as const, label: 'New password' };
  let tree!: ReactTestRenderer;
  act(() => { tree = create(h(PasswordField, props)); });
  expect(tree.root.findByType(TextInput).props).toMatchObject({ placeholder: 'New password', placeholderTextColor: '#777' });
  act(() => { tree.update(h(PasswordField, { ...props, labelShown: true })); });
  expect(tree.root.findByType(TextInput).props.placeholder).toBeUndefined();
  act(() => tree.unmount());
});
