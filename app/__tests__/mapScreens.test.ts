// The screens of "Our world", drawn for real: only the server, navigation and native parts are stand-ins.
import { createElement as h, type ComponentType } from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cityFrom } from '../src/lib/cities';
import type { World } from '../src/lib/mapLogic';

const mockRpc = jest.fn();
const mockStore = new Map<string, string | boolean>();
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
let mockWidth = 390;
let mockFont = 1;
jest.mock('lucide-react-native', () => new Proxy({ __esModule: true }, { get: (t: any, k: string) => (k in t ? t[k] : (t[k] = () => null)) }));
jest.mock('react-native-reanimated', () => {
  const { View, Text } = jest.requireActual('react-native');
  const value = (v: unknown) => ({ value: v });
  const chain: any = new Proxy(() => chain, { get: () => chain });
  return { __esModule: true, default: { View, Text }, FadeInDown: chain, Easing: chain, useReducedMotion: () => true, useSharedValue: value, useAnimatedStyle: (f: () => object) => f(), withTiming: (v: unknown) => v, withSpring: (v: unknown) => v, withRepeat: (v: unknown) => v, withSequence: (v: unknown) => v };
});
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View, useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) }));
jest.mock('../src/theme/haptics', () => ({ haptics: { press: jest.fn() } }));
jest.mock('../src/lib/supabase', () => {
  const q: any = new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: (v: unknown) => void) => ok({ data: [], error: null }) : () => q) });
  return { supabase: { rpc: (...a: unknown[]) => mockRpc(...a), from: () => q, storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) } } };
});
jest.mock('../src/lib/mmkv', () => {
  const storage = { getString: (k: string) => mockStore.get(k), getBoolean: (k: string) => mockStore.get(k), set: (k: string, v: string) => { mockStore.set(k, v); }, remove: (k: string) => { mockStore.delete(k); }, getAllKeys: () => [...mockStore.keys()] };
  return { storage, prefs: { getString: storage.getString, getBool: storage.getBoolean, set: storage.set, remove: storage.remove } };
});
let mockStatus = 'active';
jest.mock('../src/lib/AppProvider', () => ({
  useAuth: () => ({ session: { user: { id: 'me' } } }),
  useMyCouple: () => ({ isSuccess: true, data: { couple: { id: 'c1', status: mockStatus }, partner: { display_name: 'Mika', timezone: 'Europe/Lisbon' } } }),
}));
jest.mock('../src/lib/phase2Hooks', () => ({ useMyProfile: () => ({ data: { timezone: 'Asia/Singapore', weather_lat: null } }) }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => true }), router: { canGoBack: () => true, back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => mockParams, useFocusEffect: (f: () => void) => jest.requireActual('react').useEffect(f, []),
  useNavigation: () => ({ dispatch: jest.fn() }), usePreventRemove: jest.fn(),
}));
jest.mock('../src/lib/cityFile', () => ({ useCities: () => ({ list: mockCities(), failed: false, retry: jest.fn() }) }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ width: mockWidth, height: 844, scale: 3, fontScale: mockFont }) }));
jest.mock('../src/lib/useFold', () => ({ useFold: () => ({ hingeX: null, state: null }) }));
let cities: unknown;
const mockCities = () => (cities ??= jest.requireActual('../src/lib/cities').parseCities(readFileSync(join(__dirname, '../assets/map/cities.db'), 'utf8')));

const SIN = { city_id: 1880252, label: 'Singapore', region: null, lat: 1.3, lon: 103.9 };
const LIS = { city_id: 2267057, label: 'Lisbon', region: 'Portugal', lat: 38.7, lon: -9.1 };
const row = { created_by: 'me', visit_id: null, note: null, month: null };
const full: World = {
  mine: { ...SIN, hidden: false, weather: false }, theirs: LIS, trip: null,
  places: [
    { ...row, id: 'r1', city_id: 1269843, label: 'Hyderabad', region: 'Telangana, India', lat: 17.38, lon: 78.46, kind: 'been', month: '2026-05-01', note: 'Biryani, twice', created_by: 'them' },
    { ...row, id: 'r2', city_id: 360630, label: 'Cairo', region: 'Egypt', lat: 30.06, lon: 31.25, kind: 'someday' },
  ],
  visits_without_city: [{ id: 'v1', place: 'Dubai', month: '2026-02-01' }],
};
let tree: ReactTestRenderer | null = null;
jest.setTimeout(20_000); // the first test also loads the whole screen
let client: QueryClient;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
async function show(Screen: ComponentType, w: World | Error, state: object = { enabled: true, premium: false, photo_limit: 50, photos_used: 3 }) {
  mockRpc.mockImplementation(async (name: string) => (name === 'get_map_state' ? { data: state, error: null } : name === 'get_our_world' ? (w instanceof Error ? { data: null, error: w } : { data: w, error: null }) : { data: null, error: null }));
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await act(async () => { tree = create(h(QueryClientProvider, { client }, h(Screen))); });
  await settle();
  await act(async () => { tree!.root.findAll((n) => typeof n.type === 'string' && !!n.props.onLayout).forEach((n) => n.props.onLayout({ persist() {}, nativeEvent: { layout: { width: 350, height: 420, x: 0, y: 0 } } })); });
  await settle();
}
const words = () => tree!.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat(9).filter((x) => typeof x === 'string').join('')).join('|');
const labels = () => tree!.root.findAll((n) => typeof n.type === 'string' && typeof n.props.accessibilityLabel === 'string').map((n) => n.props.accessibilityLabel as string);
const press = async (label: string) => { await act(async () => { tree!.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0].props.onPress(); }); await settle(); };
const calls = (name: string) => mockRpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

beforeEach(() => { mockStatus = 'active'; mockStore.clear(); mockPush.mockReset(); mockRpc.mockReset(); mockParams = {}; mockWidth = 390; mockFont = 1; });
afterEach(async () => { await act(async () => { tree?.unmount(); }); client.clear(); });
/* eslint-disable @typescript-eslint/no-require-imports */
const OurWorld = () => h(require('../app/map/index').default);
const Add = () => h(require('../app/map/add').default);
const City = () => h(require('../app/map/city').default);

describe('Our world', () => {
  it('draws both homes and every place, and says so aloud', async () => {
    await show(OurWorld, full);
    expect(words()).toContain('11,8');
    expect(labels()).toEqual(expect.arrayContaining(['Hyderabad, been there', 'Cairo, someday', 'Singapore, your city', 'Lisbon, Mika’s city',
      'Map of your world. Your city is Singapore. Mika’s city is Lisbon. 1 place together and 1 for someday.']));
    const saved = [...mockStore.keys()].filter((k) => k.startsWith('map:world:'));
    expect(saved).toEqual(['map:world:me:c1']);
  });
  it('opens a place, takes it off, and brings it back', async () => {
    await show(OurWorld, full);
    await press('Hyderabad, been there');
    expect(words()).toContain('Biryani, twice');
    expect(words()).toContain('Added by Mika');
    await press('Take off the map');
    expect(calls('remove_place')).toEqual([{ p_id: 'r1', p_all: true }]);
    expect(words()).toContain('Hyderabad is off your map.');
    await press('Undo');
    expect(calls('restore_place')).toEqual([{ p_id: 'r1' }]);
  });
  it('shows nothing of the old couple once it has ended', async () => {
    mockStore.set('map:world:me:c1', JSON.stringify(full));
    mockStatus = 'archived';
    await show(OurWorld, full);
    expect(words()).toContain("You’re not paired with anyone yet.");
    expect(words()).not.toContain('Hyderabad');
    expect(calls('get_our_world')).toEqual([]);
  });
  it('does not save an answer that arrives after signing out', async () => {
    const { forgetMaps } = require('../src/lib/mapStore');
    await show(OurWorld, full);
    let answer: (v: unknown) => void = () => {};
    mockRpc.mockImplementation(() => new Promise((r) => { answer = r; }));
    act(() => { void client.invalidateQueries(); });
    forgetMaps();
    await act(async () => { answer({ data: full, error: null }); });
    await settle();
    expect([...mockStore.keys()].filter((k) => k.startsWith('map:world:'))).toEqual([]);
  });
  it('keeps the newer Undo when an older one finishes', async () => {
    const { showMapToast } = require('../src/lib/mapStore');
    await show(OurWorld, full);
    act(() => showMapToast({ text: 'A is off', undo: { placeId: 'a', city: 'A' } }));
    let answer: (v: unknown) => void = () => {};
    mockRpc.mockImplementation((n: string) => (n === 'restore_place' ? new Promise((r) => { answer = r; }) : Promise.resolve({ data: full, error: null })));
    await press('Undo');
    act(() => showMapToast({ text: 'B is off', undo: { placeId: 'b', city: 'B' } }));
    await act(async () => { answer({ data: null, error: null }); });
    await settle();
    expect(words()).toContain('B is off');
  });
  it('hands the city over when a someday place becomes a visit', async () => {
    await show(OurWorld, full);
    await press('Cairo, someday');
    await press('Plan a visit');
    const dismiss = tree!.root.findAll((n) => typeof n.props.onDismiss === 'function').map((n) => n.props.onDismiss as () => void);
    await act(async () => { await new Promise((r) => setTimeout(r, 500)); }); // the sheet slides away first
    await act(async () => { dismiss.forEach((d) => d()); });
    const to = mockPush.mock.calls[0][0] as { pathname: string; params: Record<string, string> };
    expect(to.pathname).toBe('/visit/plan');
    expect(cityFrom(to.params)).toMatchObject({ label: 'Cairo' });
    expect(cityFrom({ label: 'Cairo' })).toBeNull();
  });
  it('lists the same places in words', async () => {
    await show(OurWorld, full);
    await press('List');
    expect(words()).toMatch(/3,306 km from your city · May 2026/);
    expect(words()).toContain('1 city together');
    expect(labels()).toContain('Dubai. February 2026. Add the city');
  });
  it('shows map and list side by side when unfolded', async () => {
    mockWidth = 1000;
    await show(OurWorld, full);
    expect(labels()).not.toContain('List');
    expect(words()).toContain('1 city together');
  });
  it('puts the switch under the title for very large letters, without the legend', async () => {
    mockFont = 2;
    await show(OurWorld, full);
    expect(labels()).toContain('List');
    expect(words().split('|')).not.toContain('Someday');
  });
  it('asks for a city once', async () => {
    const empty: World = { mine: null, theirs: null, places: [], trip: null, visits_without_city: [] };
    await show(OurWorld, empty);
    expect(words()).toContain('A map of the two of you');
    await act(async () => { tree!.unmount(); });
    await show(OurWorld, empty);
    expect(words()).not.toContain('A map of the two of you');
    expect(words()).toContain('Start anywhere.');
  });
  it('keeps the saved map when the network is gone', async () => {
    mockStore.set('map:world:me:c1', JSON.stringify(full));
    await show(OurWorld, new Error('Network request failed'));
    await act(async () => { await new Promise((r) => setTimeout(r, 2500)); }); // after the quiet second tries
    expect(words()).toContain('You’re offline. Your map is still here.');
    expect(labels()).toContain('Hyderabad, been there');
  });
  it('forgets the saved map when the couple is gone', async () => {
    mockStore.set('map:world:me:c1', JSON.stringify(full));
    await show(OurWorld, new Error('NOT_PAIRED'));
    expect([...mockStore.keys()]).toEqual([]);
  });
  it('stays shut while the switch is off', async () => {
    await show(OurWorld, new Error('MAP_OFF'), { enabled: false, premium: false, photo_limit: 0, photos_used: 0 });
    expect(words()).toContain('Our world isn’t open yet.');
  });
});

describe('adding and settings', () => {
  it('saves only the city, a month and the note', async () => {
    await show(Add, full);
    await act(async () => { tree!.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Search for a city')[0].props.onChangeText('rome'); });
    await settle();
    await press('Rome, Lazio, Italy');
    await press('Someday');
    await press('Save');
    expect(calls('save_place')).toEqual([{ p_id: expect.stringMatching(/^[0-9a-f-]{36}$/), p_city: { id: 3169070, label: 'Rome', region: 'Lazio, Italy', lat: 41.89, lon: 12.51 }, p_kind: 'someday', p_month: null, p_note: null }]);
  });
  it('says so when the city is already there', async () => {
    mockParams = { id: '1269843', label: 'Hyderabad', region: 'Telangana, India', lat: '17.38', lon: '78.46' };
    await show(Add, full);
    expect(words()).toContain('You’ve got Hyderabad already.');
  });
  it('hides my city, and weather with it', async () => {
    await show(City, { ...full, mine: { ...SIN, hidden: true, weather: false } });
    expect(words()).toContain('Your city is hidden.');
    const [weather, hide] = tree!.root.findAll((n) => n.props.accessibilityRole === 'switch' && typeof n.props.onPress === 'function' && typeof n.type !== 'string');
    expect(weather.props.accessibilityState.disabled).toBe(true);
    await act(async () => { hide.props.onPress(); });
    expect(calls('set_home_options')).toEqual([{ p_hidden: false, p_weather: null }]);
  });
});

it('asks which city it is for a visit that is not over, and which it was for a past one', async () => {
  const { VisitCityField } = require('../src/components/map/Entries');
  for (const [past, title] of [[false, 'Which city is it?'], [true, 'Which city was it?']] as const) {
    await show(() => h(VisitCityField, { visitId: 'v9', picked: null, onPick: jest.fn(), past }), full);
    await press(tree!.root.findAll((n) => typeof n.props.accessibilityLabel === 'string' && typeof n.props.onPress === 'function')[0].props.accessibilityLabel);
    expect(words()).toContain(title);
    await act(async () => { tree!.unmount(); });
  }
});
