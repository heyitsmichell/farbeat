/** Prices only ever come from the store: the retry helper, loading / ready / missing, and the Pro and gift pages without a price. */
jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));
jest.mock('../src/lib/mmkv', () => ({ prefs: { getString: jest.fn(), set: jest.fn(), getBool: jest.fn(), remove: jest.fn() }, storage: {} }));
jest.mock('expo-updates', () => ({ channel: 'preview' }));
jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: { configure: jest.fn(), getOfferings: jest.fn(), getProducts: jest.fn(), checkTrialOrIntroductoryPriceEligibility: jest.fn(async () => ({})), PURCHASE_TYPE: { INAPP: 'inapp' }, INTRO_ELIGIBILITY_STATUS: {} },
}));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({ session: null }), useMyCouple: () => ({ data: { couple: { id: 'c' }, partner: { id: 'p', display_name: 'Sam' } } }) }));
jest.mock('../src/sync/realtime', () => ({ qk: { proStatus: () => ['pro'] } }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock('../src/lib/goBack', () => ({ goBack: jest.fn() }));
jest.mock('../src/lib/mapApi', () => ({ useMapOn: () => false }));
jest.mock('../src/lib/videoSend', () => ({ useVideoState: () => ({}) }));
jest.mock('../src/lib/phase2Hooks', () => ({ useMyProfile: () => ({}) }));
jest.mock('../src/lib/visitHooks', () => ({ useVisit: () => ({}) }));
jest.mock('../src/lib/errors', () => ({ friendlyError: String }));
jest.mock('../src/theme/haptics', () => ({ haptics: { select: jest.fn(), vibeSent: jest.fn() } }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: { text: '#222', textMuted: '#555', border: '#ddd', surface: '#fff', primary: '#c25', link: '#25c' } }) }));
jest.mock('../src/components/Mochi', () => ({ Mochi: () => null }));
jest.mock('../src/components/icons', () => ({ HeartIcon: () => null }));
jest.mock('../src/components/ErrorScreen', () => ({ RestoreResultCard: () => null }));
jest.mock('../src/components/PlaceholderScreen', () => ({ BackRow: () => null }));
jest.mock('../src/components/KeyboardAvoid', () => ({ KeyboardAvoid: ({ children }: { children: unknown }) => children }));
jest.mock('../src/ui', () => {
  const React = require('react');
  const { Pressable, Text, View } = require('react-native');
  const text = ({ children }: any) => React.createElement(Text, null, children);
  return {
    Body: text, H1: text, Caption: text, Screen: ({ children }: any) => React.createElement(View, null, children),
    Button: ({ title, onPress, disabled, busy }: any) => React.createElement(Pressable, { testID: 'button', accessibilityLabel: title, accessibilityState: { disabled: !!disabled, busy: !!busy }, onPress, disabled }, React.createElement(Text, null, title)),
    PressableScale: ({ children, onPress, accessibilityLabel, accessibilityRole, disabled }: any) => React.createElement(Pressable, { accessibilityLabel, accessibilityRole, onPress, disabled }, children),
  };
});

import { createElement, type ComponentType } from 'react';
import { TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import Purchases from 'react-native-purchases';
import { storeState } from '../src/lib/proLogic';
import { STORE_LIMIT_MS, askStore } from '../src/lib/storeRetry';
import { configurePurchases, loadGiftPrice, loadOfferings } from '../src/lib/purchases';
import { useGiftPrice, useOfferings } from '../src/lib/pro';
import Paywall from '../app/paywall';
import Gift from '../app/gift';

const getOfferings = Purchases.getOfferings as jest.Mock;
const getProducts = Purchases.getProducts as jest.Mock;
const offering = (...plans: [string, string][]) => ({ current: { availablePackages: plans.map(([id, priceString]) => ({ product: { identifier: id, priceString, price: 10 } })) } });
/** Lets every wait of the retry helper pass. */
const pass = (ms = STORE_LIMIT_MS) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeAll(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  process.env.EXPO_PUBLIC_RC_IOS_KEY = 'goog_x';
  process.env.EXPO_PUBLIC_RC_ANDROID_KEY = 'goog_x';
});
beforeEach(() => { jest.useFakeTimers(); });
let tree: ReactTestRenderer | undefined;
let client: QueryClient | undefined;
afterEach(async () => {
  await act(async () => { tree?.unmount(); });
  client?.clear(); tree = undefined; client = undefined;
  onlineManager.setOnline(true);
  jest.useRealTimers();
  getOfferings.mockReset(); getProducts.mockReset();
});
const show = async (C: ComponentType) => {
  client = new QueryClient();
  await act(async () => { tree = create(createElement(QueryClientProvider, { client: client! }, createElement(C))); });
  await pass(0);
};
const texts = () => JSON.stringify(tree!.toJSON());
const button = () => tree!.root.findAll((n) => n.props.testID === 'button' && typeof n.props.onPress === 'function')[0];

describe('askStore', () => {
  const run = async <T,>(p: Promise<T>, ms = STORE_LIMIT_MS) => { const r = p.then((v) => ({ v }), (e: Error) => ({ e: e.message })); await jest.advanceTimersByTimeAsync(ms); return r; };
  it('succeeds on the second try, after 900 ms', async () => {
    const ask = jest.fn().mockRejectedValueOnce(new Error('net')).mockResolvedValue('€1');
    const r = askStore<string>(true, ask);
    await jest.advanceTimersByTimeAsync(899);
    expect(ask).toHaveBeenCalledTimes(1);
    await expect(run(r, 1)).resolves.toEqual({ v: '€1' });
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('gives up after three tries, and an empty answer counts as a failure', async () => {
    const ask = jest.fn(async () => '');
    await expect(run(askStore(true, ask))).resolves.toEqual({ e: 'the store sent no price' });
    expect(ask).toHaveBeenCalledTimes(3);
  });
  it('ends a hanging store call at the limit', async () => {
    const ask = jest.fn(() => new Promise<string>(() => {}));
    await expect(run(askStore(true, ask))).resolves.toEqual({ e: 'the store did not answer in time' });
    expect(ask).toHaveBeenCalledTimes(1);
  });
  it('fails at once when purchases are not configured', async () => {
    const ask = jest.fn();
    await expect(run(askStore(false, ask), 0)).resolves.toEqual({ e: 'purchases are not configured' });
    expect(ask).not.toHaveBeenCalled();
  });
});

it('maps the query to loading, ready and missing, keeping earlier prices', () => {
  expect(storeState(false, true, false)).toBe('loading');
  expect(storeState(false, false, false)).toBe('loading');
  expect(storeState(false, false, true)).toBe('missing');
  expect(storeState(false, true, true)).toBe('loading');
  expect(storeState(true, false, true)).toBe('ready');
});

// Order matters: purchases are configured only after this one.
it('not configured: no price and no store call', async () => {
  await expect(loadOfferings()).rejects.toThrow('not configured');
  await expect(loadGiftPrice()).rejects.toThrow('not configured');
  expect(getOfferings).not.toHaveBeenCalled();
  configurePurchases();
});

it('asks the store even offline, ends missing, keeps prices when a refresh fails', async () => {
  onlineManager.setOnline(false);
  getOfferings.mockRejectedValue(new Error('offline'));
  getProducts.mockResolvedValue([]);
  let v!: { o: ReturnType<typeof useOfferings>; g: ReturnType<typeof useGiftPrice> };
  await show(() => { v = { o: useOfferings(), g: useGiftPrice() }; return null; });
  expect([v.o.state, v.g.state]).toEqual(['loading', 'loading']);
  await pass();
  expect([v.o.state, v.g.state, v.g.price]).toEqual(['missing', 'missing', null]);
  expect(v.o.loaded.offers).toEqual({});

  getProducts.mockResolvedValue([{ priceString: '€27,99' }]);
  await act(async () => { v.g.retry(); });
  await pass(0);
  expect([v.g.state, v.g.price]).toEqual(['ready', '€27,99']);

  getProducts.mockRejectedValue(new Error('offline'));
  await act(async () => { v.g.retry(); });
  await pass();
  expect([v.g.state, v.g.price]).toEqual(['ready', '€27,99']);
});

it('Pro page: loading, then missing without any amount, then only the plans with a price', async () => {
  getOfferings.mockRejectedValue(new Error('offline'));
  await show(Paywall);
  for (const plan of ['Yearly', 'Monthly', 'Lifetime']) expect(tree!.root.findAll((n) => n.props.accessibilityLabel === `${plan}, getting the price`).length).toBeGreaterThan(0);
  expect(button().props.accessibilityLabel).toBe('Getting prices…');
  expect(button().props.accessibilityState).toEqual({ disabled: true, busy: true });
  expect(texts()).not.toMatch(/Best value|radio|\$|we remind you/);

  await pass();
  expect(texts()).toContain('We couldn’t reach the store');
  expect(texts()).toContain('Terms');
  expect(texts()).toContain('Maybe later');
  expect(texts()).toContain('Restore');
  expect(texts()).not.toMatch(/Best value|radio"|\$|we remind you/);
  expect(button().props.accessibilityLabel).toBe('Try again');

  getOfferings.mockResolvedValue(offering(['couple_pro_monthly', '€4,49']));
  await act(async () => { button().props.onPress(); });
  await pass(0);
  expect(button().props.accessibilityLabel).toBe('Continue for €4,49 a month');
  expect(texts()).not.toMatch(/Yearly|Lifetime/);
});

it('gift page: the note survives a missing price and a retry', async () => {
  getProducts.mockRejectedValue(new Error('offline'));
  await show(Gift);
  expect(button().props.accessibilityLabel).toBe('Getting the price…');
  await act(async () => { tree!.root.findByType(TextInput).props.onChangeText('for us'); });
  await pass();
  expect(texts()).toContain('Your note stays here.');
  expect(button().props.accessibilityState).toEqual({ disabled: false, busy: false });
  getProducts.mockResolvedValue([{ priceString: '€27,99' }]);
  await act(async () => { button().props.onPress(); });
  await pass(0);
  expect(button().props.accessibilityLabel).toBe('Gift for €27,99');
  expect(tree!.root.findByType(TextInput).props.value).toBe('for us');
});
