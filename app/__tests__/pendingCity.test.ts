// The city picked at About you: shown only when the map is open, kept on the phone, saved once after pairing.
import { createElement as h } from 'react';
import { AppState, Keyboard } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CityRow } from '../src/components/CityRow';
import { usePendingCity } from '../src/lib/pendingCityHooks';
import { forgetPendingCities, keepPendingCity, readPendingCity } from '../src/lib/pendingCity';
import { forgetMaps } from '../src/lib/mapStore';

const mockStore = new Map<string, string>();
const mockRpc = jest.fn();
let mockConfig: { data: unknown; error: unknown };
let mockOn = true;
jest.mock('lucide-react-native', () => ({ ChevronRight: () => null }));
jest.mock('../src/lib/mmkv', () => ({ storage: { getString: (k: string) => mockStore.get(k), set: (k: string, v: string) => { mockStore.set(k, v); }, remove: (k: string) => { mockStore.delete(k); }, getAllKeys: () => [...mockStore.keys()] } }));
jest.mock('../src/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => mockConfig }) }) }) } }));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
const mockRefresh = async () => {};
jest.mock('../src/lib/mapApi', () => ({
  useMapOn: () => mockOn, useRefreshMap: () => mockRefresh,
  fetchWorld: () => mockRpc('get_our_world'), setHomeCity: (c: unknown) => mockRpc('set_home_city', c),
}));
jest.mock('../src/ui', () => {
  const { Text, Pressable } = jest.requireActual('react-native');
  return { Body: Text, Caption: Text, PressableScale: Pressable };
});
jest.mock('../src/components/map/CitySheet', () => ({ CitySheet: 'CitySheet' }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {} }) }));

const LIS = { id: 2267057, label: 'Lisbon', region: 'Portugal', lat: 38.7, lon: -9.1 };
let tree: ReactTestRenderer | null = null;
let client: QueryClient;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
async function mount(C: () => unknown) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 1, gcTime: Infinity } } });
  await act(async () => { tree = create(h(QueryClientProvider, { client }, h(C as () => null))); });
  await settle();
  await settle();
}
const Saver = () => { usePendingCity(); return null; };
const sheet = () => tree!.root.find((n) => (n.type as unknown) === 'CitySheet');
const calls = (name: string) => mockRpc.mock.calls.filter((c) => c[0] === name);
const server = (mine: unknown, fail?: string) => mockRpc.mockImplementation(async (name: string) => {
  if (name === 'set_home_city' && fail) throw new Error(fail);
  return { mine };
});

beforeEach(() => { mockStore.clear(); mockRpc.mockReset(); mockOn = true; mockConfig = { data: { map_enabled: true }, error: null }; });
afterEach(async () => { await act(async () => { tree?.unmount(); }); tree = null; client?.clear(); });

it.each([
  ['off', { data: { map_enabled: false }, error: null }],
  ['unreadable', { data: null, error: new Error('down') }],
])('hides the row when the switch is %s', async (_n, config) => {
  mockConfig = config;
  await mount(CityRow);
  expect(tree!.toJSON()).toBeNull();
});

it('drops the keyboard before the sheet opens (QA-P2-310)', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  await mount(CityRow);
  await act(async () => { tree!.root.find((n) => typeof n.props.onPress === 'function' && !!n.props.accessibilityLabel).props.onPress(); });
  expect(dismiss).toHaveBeenCalled();
  expect(sheet().props.visible).toBe(true);
  dismiss.mockRestore();
});

it('keeps the pick on the phone and can remove it', async () => {
  await mount(CityRow);
  await act(async () => { sheet().props.onPick({ ...LIS, tz: 'Europe/Lisbon' }); });
  expect(readPendingCity('me')).toEqual(LIS);
  expect(JSON.stringify(tree!.toJSON())).toContain('Lisbon');
  forgetMaps(); // the unpaired wipe leaves it alone
  expect(readPendingCity('me')).toEqual(LIS);
  await act(async () => { sheet().props.onClear(); });
  expect(readPendingCity('me')).toBeNull();
  expect(mockRpc).not.toHaveBeenCalled();
});

it('saves once, after pairing with the map on', async () => {
  keepPendingCity('me', LIS); server(null); mockOn = false;
  await mount(Saver);
  expect(mockRpc).not.toHaveBeenCalled();
  await act(async () => { tree!.unmount(); });
  mockOn = true;
  await mount(Saver);
  expect(calls('set_home_city')).toEqual([['set_home_city', LIS]]);
  expect(readPendingCity('me')).toBeNull();
});

it('does not overwrite a city chosen since', async () => {
  keepPendingCity('me', LIS); server({ label: 'Rome' });
  await mount(Saver);
  expect(calls('set_home_city')).toEqual([]);
  expect(readPendingCity('me')).toBeNull();
});

it('keeps it on a network error and tries again on focus', async () => {
  const listen = AppState.addEventListener as jest.Mock;
  listen.mockClear();
  keepPendingCity('me', LIS); server(null, 'Network request failed');
  await mount(Saver);
  expect(readPendingCity('me')).toEqual(LIS);
  server(null);
  await act(async () => { listen.mock.calls.forEach(([, f]) => (f as (s: string) => void)('active')); });
  await settle();
  expect(readPendingCity('me')).toBeNull();
});

it('drops it when the server refuses it for good, and on sign-out', async () => {
  keepPendingCity('me', LIS); server(null, 'INVALID_ARGS');
  await mount(Saver);
  expect(readPendingCity('me')).toBeNull();
  keepPendingCity('me', LIS);
  forgetPendingCities();
  expect(readPendingCity('me')).toBeNull();
});
