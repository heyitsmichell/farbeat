// The line under "Create your space": the age confirmation and the two links.
import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { FinePrint, PRIVACY_URL, TERMS_URL } from '../src/components/AuthBits';

const mockOpen = jest.fn(async (_url: string) => {});
jest.mock('react-native', () => {
  const R = jest.requireActual('react');
  const el = (name: string) => ({ children, ...p }: { children?: unknown }) => R.createElement(name, p, children);
  return { Linking: { openURL: (u: string) => mockOpen(u) }, Text: el('Text'), View: el('View') };
});
jest.mock('../src/ui', () => ({ IconButton: () => null, LABEL_MAX_SCALE: 1.6 }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {}, mode: 'light' }) }));
jest.mock('lucide-react-native', () => ({ ChevronLeft: () => null }));
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }));

const flat = (n: unknown): string => (typeof n === 'string' ? n : (n as { children: unknown[] }).children.map(flat).join(''));

it('says exactly what was approved, with both links', async () => {
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(h(FinePrint)); });
  expect(flat(tree.toJSON())).toBe('By continuing you confirm you’re 18 or over and agree to the Terms of Use and Privacy Policy. We never post anything for you.');
  tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.props.accessibilityRole === 'link').forEach((n) => n.props.onPress());
  expect(mockOpen.mock.calls.map((c) => c[0])).toEqual([TERMS_URL, PRIVACY_URL]);
  await act(async () => { tree.unmount(); });
});
