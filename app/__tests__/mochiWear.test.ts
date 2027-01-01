/** Things for Mochi to wear (CONTRACT-mochi-accessories-2027-01-01): rules, every page, and Settings › Your Mochi. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import YourMochi from '../app/settings/mochi';
import { keepTap, previewCanHide, previewSticks, wearTap } from '../src/lib/mochiWearLogic';
import { canUse, parseProStatus, proRequiredFeature } from '../src/lib/proLogic';
import { MOCHI_COLOURS, MOCHI_WEAR_ORDER, MOCHI_WEAR_PRO, resolveMochiColours, resolveMochiWear } from '../src/theme/tokens';
import { en } from '../src/i18n/en';

type Hook = Record<string, unknown>;
let mockHook: Hook = {};
let mockPair: unknown = null;
let mockPro = { pro: false, known: true };
const mockPutOn = jest.fn();
const mockPick = jest.fn();
jest.mock('../src/lib/mochiColours', () => ({ useMochiColours: () => mockHook, useSetMochiColour: () => mockPick, useSetMochiWear: () => mockPutOn }));
jest.mock('../src/lib/AppProvider', () => ({ useMyCouple: () => ({ data: mockPair }) }));
jest.mock('../src/lib/pro', () => ({ useProStatus: () => mockPro }));
jest.mock('../src/lib/useVisitPanes', () => ({ useVisitPanes: () => false }));
jest.mock('../src/lib/errors', () => ({ errorCode: (e: { message?: string }) => e?.message ?? null }));
jest.mock('../src/ui', () => ({ Screen: 'Screen', Caption: 'Caption', H1: 'H1', Button: 'Button', PressableScale: 'Pressable' }));
jest.mock('../src/components/PlaceholderScreen', () => ({ BackRow: () => null }));
jest.mock('../src/components/Mochi', () => ({ Mochi: 'Mochi' }));
jest.mock('../src/components/MochiProSheet', () => ({ MochiProSheet: 'ProSheet' }));
jest.mock('../src/components/TwoPane', () => ({ TwoPane: 'TwoPane' }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {}, mode: 'light' }) }));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('../src/i18n', () => ({ useT: () => (k: string) => k }));

const root = join(__dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');

describe('rules', () => {
  const colours = resolveMochiColours('mint', 'peach');
  test('my scarf takes their colour and theirs takes mine', () => {
    expect(resolveMochiWear('scarf', 'scarf', colours)).toEqual({ meWear: { item: 'scarf', scarf: MOCHI_COLOURS.peach }, themWear: { item: 'scarf', scarf: MOCHI_COLOURS.mint } });
  });
  test('nothing, or an item from a newer app, draws nothing', () => {
    expect(resolveMochiWear(null, 'crown', colours)).toEqual({ meWear: null, themWear: null });
  });
  test('alone, the scarf is Blush, or Butter for a Blush Mochi', () => {
    expect(resolveMochiWear('scarf', null, resolveMochiColours('mint', null)).meWear?.scarf).toBe(MOCHI_COLOURS.blush);
    expect(resolveMochiWear('scarf', null, resolveMochiColours('blush', null)).meWear?.scarf).toBe(MOCHI_COLOURS.butter);
  });
  test('only the scarf is free, and the server asks for Pro for the same items', () => {
    expect(MOCHI_WEAR_ORDER.filter((k) => !MOCHI_WEAR_PRO[k])).toEqual(['scarf']);
    const sql = read('../supabase/migrations/20261230000074_mochi_wear.sql');
    expect(sql).toContain(`in (${MOCHI_WEAR_ORDER.map((k) => `'${k}'`).join(', ')})`);
    expect(sql).toMatch(/p_wear <> 'scarf' then\s+perform private\.require_pro\(v_couple, 'mochi_wear'\)/);
  });
  test('taps', () => {
    expect(wearTap('scarf', null, false)).toBe('save');
    expect(wearTap(null, 'bow', false)).toBe('save');
    expect(wearTap('bow', null, false)).toBe('try');
    expect(wearTap('bow', null, true)).toBe('save');
    expect(wearTap('bow', 'bow', false)).toBe('back'); // Pro ended: what is on stays on
    expect(wearTap(null, null, false)).toBe('back');
    expect([keepTap(true, true), keepTap(false, true), keepTap(false, false)]).toEqual(['save', 'sheet', 'save']);
  });
  test('the preview stays on top only where it leaves room', () => {
    expect([previewSticks(false, 1, 844), previewSticks(true, 1, 844), previewSticks(false, 1.35, 844), previewSticks(false, 1, 500)]).toEqual([true, false, false, false]);
    // a phone on its side has two panes but little height: trying something on brings the preview back
    expect([previewCanHide(false, 1, 844), previewCanHide(false, 1.5, 844), previewCanHide(true, 1, 740), previewCanHide(true, 1, 400)]).toEqual([false, true, false, true]);
  });
  test('the Pro refusal is recognised', () => {
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', details: 'mochi_wear', hint: 'mochi_wear' })).toBe('mochi_wear');
    expect(canUse('mochi_wear', parseProStatus({ pro: false }))).toBe(false);
  });
  test('every item has its words', () => {
    const m = en.settings.mochi;
    for (const k of MOCHI_WEAR_ORDER) { expect(m.wear[k]).toBeTruthy(); if (k !== 'scarf') expect(m.keep[k]).toBeTruthy(); }
    expect(JSON.stringify(m)).not.toMatch(/—|'/);
  });
});

describe('every page', () => {
  const files = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : e.name.endsWith('.tsx') ? [`${dir}/${e.name}`] : []));
  const tags = [...files('app'), ...files('src')].flatMap((f) => (read(f).match(/<Mochi\s[^>]*>/g) ?? []).map((m) => ({ f, m })));
  test('a person’s Mochi of 40 or more shows what they wear', () => {
    const bare = tags.filter(({ m }) => /mochiMe|mochiThem|myColour|mochiColor\b|VIBE_META\[(myVibe|theirs)/.test(m) && !(Number(/size=\{(\d+)\}/.exec(m)?.[1] ?? 99) < 40) && !/wear=/.test(m));
    expect(bare).toEqual([]);
  });
  test('each one wears their own', () => {
    const swapped = tags.filter(({ m }) => (/color=\{mochiMe\}/.test(m) && /wear=\{themWear\}/.test(m)) || (/color=\{mochiThem\}/.test(m) && /wear=\{meWear\}/.test(m)));
    expect(swapped).toEqual([]);
  });
  test('a Mochi that stands for nobody wears nothing', () => {
    expect(tags.filter(({ m }) => m.includes('#DCCBFF') && m.includes('wear='))).toEqual([]);
    expect(read('src/components/LockScreen.tsx')).not.toMatch(/wear=/);
  });
  test('the app asks the server for it, for both people', () => {
    expect(read('src/lib/profile.ts')).toMatch(/mochi_colour, mochi_wear'/);
    expect(read('src/lib/data.ts')).toMatch(/mochi_colour, mochi_wear'\)/);
  });
});

describe('Settings › Your Mochi', () => {
  let tree: ReactTestRenderer;
  const all = (type: string) => tree.root.findAll((n) => (n.type as unknown) === type);
  const mount = async () => { await act(async () => { tree = create(createElement(YourMochi)); }); };
  const again = async () => { await act(async () => { tree.update(createElement(YourMochi)); }); };
  const swatch = (k: string) => all('Pressable').find((n) => n.props.accessibilityLabel === `settings.mochi.wear.${k}` || (n.props.accessibilityLabel === 'settings.mochi.wearProA11y' && JSON.stringify(n.findAllByType(Text).map((x) => x.props.children)).includes(`wear.${k}`)))!;
  const tap = async (k: string) => { await act(async () => { swatch(k).props.onPress(); }); };
  const press = async (title: string) => { await act(async () => { all('Button').find((b) => b.props.title === title)!.props.onPress(); }); };
  const mine = () => all('Mochi')[0].props.wear?.item ?? null;
  const sheet = () => all('ProSheet')[0].props;
  const checked = () => all('Pressable').filter((n) => n.props.accessibilityState.checked && !String(n.props.accessibilityLabel).includes('swatchA11y'));
  const texts = () => JSON.stringify(tree.root.findAllByType(Text).map((n) => n.props.children));
  const wears = (wearing: string | null, more: Hook = {}) => { mockHook = { me: '#CDEBDB', them: '#FFD3B8', mine: 'mint', theirs: 'peach', loaded: true, failed: false, wearing, themWear: null, ...more }; };
  let warn: jest.SpyInstance;
  beforeEach(() => { jest.clearAllMocks(); mockPutOn.mockResolvedValue(undefined); mockPro = { pro: false, known: true }; mockPair = { partner: { display_name: 'Mika' }, couple: {} }; wears(null); warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(async () => { await act(async () => { tree?.unmount(); }); warn.mockRestore(); });

  test('the scarf saves at once', async () => {
    await mount(); await tap('scarf');
    expect(mockPutOn).toHaveBeenCalledWith('scarf');
  });
  test('without Pro the bow is only tried on, and Keep opens the sheet', async () => {
    wears('scarf'); await mount(); await tap('bow');
    expect(mine()).toBe('bow'); expect(mockPutOn).not.toHaveBeenCalled(); expect(texts()).toContain('settings.mochi.trying');
    await press('settings.mochi.keep.bow');
    expect(sheet().visible).toBe(true); expect(mockPutOn).not.toHaveBeenCalled();
    await act(async () => { sheet().onClose(); });
    expect(mine()).toBe('scarf'); expect(sheet().visible).toBe(false);
  });
  test('going to the Pro page keeps the item on, and it saves itself when Pro arrives', async () => {
    await mount(); await tap('flower'); await press('settings.mochi.keep.flower');
    await act(async () => { sheet().onSee(); });
    expect(mine()).toBe('flower'); expect(mockPutOn).not.toHaveBeenCalled();
    mockPro = { pro: true, known: true }; await again();
    expect(mockPutOn).toHaveBeenCalledTimes(1); expect(mockPutOn).toHaveBeenCalledWith('flower');
  });
  test('Pro arriving while someone only looks saves nothing', async () => {
    await mount(); await tap('flower');
    mockPro = { pro: true, known: true }; await again();
    expect(mockPutOn).not.toHaveBeenCalled();
    await press('settings.mochi.keep.flower'); expect(mockPutOn).toHaveBeenCalledWith('flower');
  });
  test('choosing something else after the Pro page doesn’t save the tried item later', async () => {
    await mount(); await tap('flower'); await press('settings.mochi.keep.flower'); await act(async () => { sheet().onSee(); });
    await tap('bow'); mockPro = { pro: true, known: true }; await again();
    expect(mockPutOn).not.toHaveBeenCalled();
  });
  test('with Pro every item saves and no tag shows', async () => {
    mockPro = { pro: true, known: true }; await mount(); await tap('luggage_tag');
    expect(mockPutOn).toHaveBeenCalledWith('luggage_tag'); expect(texts()).not.toContain('proTag');
  });
  test('Pro ended: the bow stays on, another Pro item is only tried on, taking it off saves', async () => {
    wears('bow'); await mount();
    expect(mine()).toBe('bow'); expect(all('Button')).toHaveLength(0);
    await tap('flower'); expect(mockPutOn).not.toHaveBeenCalled(); expect(mine()).toBe('flower');
    await tap('bow'); expect(mine()).toBe('bow'); expect(mockPutOn).not.toHaveBeenCalled();
    await tap('nothing'); expect(mockPutOn).toHaveBeenCalledWith(null);
  });
  test('the server says Pro is needed: the sheet, not an error', async () => {
    mockPro = { pro: false, known: false }; mockPutOn.mockRejectedValue({ message: 'PRO_REQUIRED', details: 'mochi_wear' });
    await mount(); await tap('bow'); await press('settings.mochi.keep.bow');
    expect(mockPutOn).toHaveBeenCalledWith('bow'); expect(sheet().visible).toBe(true); expect(mine()).toBe('bow'); expect(texts()).not.toContain('wearFailed');
  });
  test('a failed save and the daily limit say so', async () => {
    mockPutOn.mockRejectedValueOnce({ message: 'nope' }).mockRejectedValueOnce({ message: 'RATE_LIMITED' });
    await mount(); await tap('scarf'); expect(texts()).toContain('settings.mochi.wearFailed');
    await tap('scarf'); expect(texts()).toContain('settings.mochi.wearRateLimited');
  });
  test('alone: a Pro item can be tried on, but there is no Keep button', async () => {
    mockPair = null; mockPro = { pro: false, known: false }; await mount();
    expect(texts()).toContain('proTag'); await tap('bow');
    expect(mine()).toBe('bow'); expect(texts()).toContain('settings.mochi.tryingSolo'); expect(all('Button')).toHaveLength(0);
  });
  test('before my profile loads nothing is ticked and taps do nothing', async () => {
    wears(null, { loaded: false, mine: null }); await mount();
    expect(checked()).toHaveLength(0); await tap('scarf'); expect(mockPutOn).not.toHaveBeenCalled();
  });
  test('two quick taps save once', async () => {
    let done: () => void = () => {}; mockPutOn.mockImplementation(() => new Promise<void>((r) => { done = r; }));
    await mount(); await tap('scarf'); await tap('nothing'); await tap('scarf');
    expect(mockPutOn).toHaveBeenCalledTimes(1); await act(async () => { done(); });
  });
});
