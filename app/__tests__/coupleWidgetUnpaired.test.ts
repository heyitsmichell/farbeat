/** QA-P2-276: with nobody paired the Couple widget draws only the invitation (Figma 82:268), on Android and iPhone. */
import { emptyWidgetProps, signedOutWidgetProps } from '../src/widgets/CoupleWidget';

jest.mock('expo-widgets', () => ({ createWidget: jest.fn() }), { virtual: true });
jest.mock('@expo/ui/jetpack-compose', () => ({ Box: 'Box', Column: 'Column', Text: 'Text' }));
jest.mock('@expo/ui/jetpack-compose/modifiers', () => new Proxy({}, { get: () => () => ({}) }));
jest.mock('@expo/ui/swift-ui', () => ({ Text: 'Text', VStack: 'VStack', HStack: 'HStack', Spacer: 'Spacer', Image: 'Image' }));
jest.mock('@expo/ui/swift-ui/modifiers', () => new Proxy({}, { get: () => () => ({}) }));

// The 'widget' directive turns a layout into its source text; evaluate it with stand-ins, as the widget runtime does.
function load(file: string): (props: object, env: object) => unknown {
  const babel = require('@babel/core');
  const fs = require('fs');
  const src = fs.readFileSync(require.resolve(file), 'utf8').replace(/^\s*'widget';\s*$/m, '');
  const { code } = babel.transformSync(src, { filename: 'layout.tsx', babelrc: false, configFile: false, presets: [['@babel/preset-typescript', { isTSX: true, allExtensions: true }], ], plugins: [['@babel/plugin-transform-react-jsx', { runtime: 'automatic' }], '@babel/plugin-transform-modules-commonjs'] });
  const mod = { exports: {} as Record<string, never> };
  new Function('require', 'module', 'exports', code)(require, mod, mod.exports);
  return (mod.exports as never as { CoupleWidgetLayout: (p: object, e: object) => unknown }).CoupleWidgetLayout;
}

function texts(node: unknown): string[] {
  if (node == null || node === false) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(texts);
  return texts((node as { props?: { children?: unknown } }).props?.children);
}
const words = (n: unknown) => texts(n).map((s) => s.trim()).filter(Boolean);

describe.each([
  ['Android', '../src/widgets/CoupleWidgetLayout.android.tsx', [undefined]],
  ['iPhone', '../src/widgets/CoupleWidgetLayout.ios.tsx', ['systemSmall', 'systemMedium', 'accessoryRectangular']],
])('%s', (_os, file, families) => {
  it.each(families)('unpaired shows only the invitation (%s)', (widgetFamily) => {
    const layout = load(file);
    expect(words(layout(emptyWidgetProps, { colorScheme: 'light', widgetFamily }))).toEqual(['Pair up to begin']);
  });
  it('signed out still wins', () => {
    expect(words(load(file)(signedOutWidgetProps, { colorScheme: 'light' }))).toEqual(['Signed out', 'Tap to sign in']);
  });
});
