// Save a memory when the free photo count is known, late or unreachable (QA-P2-311).
import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AddMemory from '../app/memories/add';

const mockState = jest.fn();
const mockAdd = jest.fn(async (..._a: unknown[]) => 'm1');
const mockCheck = jest.fn(() => false);
let mockUri = 'file://a.jpg';
jest.mock('lucide-react-native', () => ({ ChevronDown: () => null, ChevronUp: () => null, ChevronRight: () => null, Images: () => null, Globe: () => null, MapPin: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('expo-image-picker', () => ({
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
  getMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: mockUri }] }),
}));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }), useMyCouple: () => ({ data: { couple: { id: 'c1' }, partner: { display_name: 'Mika' } } }) }));
jest.mock('../src/lib/memoriesApi', () => ({
  addMemory: (...a: unknown[]) => mockAdd(...a), invalidateMemories: async () => {}, memoryError: () => 'error',
  CAPTION_MAX: 140, PICK_QUALITY: 1, dateLabel: () => 'today', isFutureDate: () => false, partsToISO: () => '2026-01-01',
}));
jest.mock('../src/lib/mapApi', () => ({
  useMapState: () => jest.requireActual('@tanstack/react-query').useQuery({ queryKey: ['map-state'], queryFn: () => mockState(), retry: false }),
  useRefreshMap: () => async () => {}, useMapOn: () => false, setMemoryPlace: async () => {},
  useWorld: () => ({}), useMapPhotos: () => ({}), useMyMapPhotos: () => ({}), useMemoryPlace: () => ({}),
}));
jest.mock('../src/components/ProMomentSheet', () => ({ useProGate: () => ({ pro: false, check: mockCheck, handleError: () => false, sheet: null }) }));
jest.mock('../src/ui', () => {
  const { Text, View, Pressable } = jest.requireActual('react-native');
  return { Body: Text, Caption: Text, H1: Text, Screen: View, PressableScale: Pressable, Button: 'Button' };
});
jest.mock('../src/components/KeyboardAvoid', () => ({ KeyboardAvoid: jest.requireActual('react-native').View, scrollToEndWhenKeyboardUp: () => () => {} }));
jest.mock('../src/components/PlaceholderScreen', () => ({ BackRow: () => null }));
jest.mock('../src/components/SheetModal', () => ({ SheetModal: 'SheetModal' }));
jest.mock('../src/components/map/CitySheet', () => ({ CitySheet: () => null }));
jest.mock('../src/lib/review', () => ({ maybeAskForReview: async () => {} }));
jest.mock('../src/components/visit/Sheet', () => ({ Sheet: 'Sheet' }));
jest.mock('../src/components/map/WorldMap', () => ({ WorldMap: () => null }));
jest.mock('../src/components/map/Bits', () => ({ CityLine: () => null, TextButton: () => null }));
jest.mock('../src/lib/mmkv', () => ({ storage: { getString: () => undefined, set: () => {}, remove: () => {}, getAllKeys: () => [] }, prefs: { getString: () => undefined, getBool: () => undefined, set: () => {}, remove: () => {} } }));
jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
jest.mock('../src/lib/visitHooks', () => ({ usePeople: () => ({}) }));
jest.mock('../src/lib/phase2Hooks', () => ({ useMyProfile: () => ({}) }));
jest.mock('../src/lib/goBack', () => ({ goBack: () => {} }));
jest.mock('../src/i18n', () => ({ useT: () => (k: string) => k }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {} }) }));

const free = (used: number, limit = 50) => ({ enabled: false, premium: false, photo_limit: limit, photos_used: used });
let tree: ReactTestRenderer;
let client: QueryClient;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const button = () => tree.root.find((n) => (n.type as unknown) === 'Button' && n.props.title !== 'Cancel' && /Sav/.test(n.props.title));
const limitSheet = () => tree.root.find((n) => (n.type as unknown) === 'Sheet').props.visible;
async function mount() {
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  await act(async () => { tree = create(h(QueryClientProvider, { client }, h(AddMemory))); });
  await settle();
  // Choose from the library: the choice runs once the sheet has gone.
  await act(async () => { tree.root.find((n) => n.props.accessibilityLabel === 'Choose from library' && !!n.props.onPress).props.onPress(); });
  await act(async () => { tree.root.find((n) => (n.type as unknown) === 'SheetModal').props.onClosed(); });
  await settle();
}
const save = async (taps = 1) => {
  await act(async () => { const { onPress } = button().props; for (let i = 0; i < taps; i++) onPress(); });
  await settle();
};

beforeEach(() => { mockState.mockReset(); mockAdd.mockClear(); mockCheck.mockClear(); });
afterEach(async () => { await act(async () => { tree.unmount(); }); client.clear(); });

it('asks once more when the count is unknown, and saves if photos are left', async () => {
  mockState.mockRejectedValueOnce(new Error('weak')).mockResolvedValue(free(3));
  await mount();
  await save();
  expect(mockState).toHaveBeenCalledTimes(2);
  expect(mockAdd).toHaveBeenCalledTimes(1);
  expect(mockCheck).not.toHaveBeenCalled();
});

it('saves and leaves it to the server when the count cannot be read', async () => {
  mockState.mockRejectedValue(new Error('down'));
  await mount();
  await save();
  expect(mockAdd).toHaveBeenCalledTimes(1);
  expect(mockCheck).not.toHaveBeenCalled();
});

it('opens the limit sheet when no photos are left', async () => {
  mockState.mockResolvedValue(free(50));
  await mount();
  await save();
  expect(limitSheet()).toBe(true);
  expect(mockAdd).not.toHaveBeenCalled();
});

it('lets Pro decide when there is no free allowance', async () => {
  mockState.mockResolvedValue(free(0, 0));
  await mount();
  await save();
  expect(mockCheck).toHaveBeenCalledWith('memories');
  expect(mockAdd).not.toHaveBeenCalled();
});

it('saves once on a double tap while still asking', async () => {
  let answer: (v: unknown) => void = () => {};
  mockState.mockRejectedValueOnce(new Error('weak')).mockImplementation(() => new Promise((r) => { answer = r; }));
  await mount();
  await save(2);
  expect(button().props.disabled).toBe(true);
  await act(async () => { answer(free(3)); });
  await settle();
  expect(mockAdd).toHaveBeenCalledTimes(1);
});

it('stops waiting after 4 seconds when no answer comes', async () => {
  mockState.mockRejectedValueOnce(new Error('weak')).mockImplementation(() => new Promise(() => {}));
  await mount();
  jest.useFakeTimers();
  try {
    await act(async () => { button().props.onPress(); });
    await act(async () => { await jest.advanceTimersByTimeAsync(3999); });
    expect(mockAdd).not.toHaveBeenCalled();
    await act(async () => { await jest.advanceTimersByTimeAsync(1); });
    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(mockCheck).not.toHaveBeenCalled();
  } finally { jest.useRealTimers(); }
});

it('keeps one id for a picked photo across retries, and a new one for another photo', async () => {
  mockState.mockResolvedValue(free(3));
  mockAdd.mockRejectedValueOnce(new Error('lost reply')).mockRejectedValueOnce(new Error('lost reply'));
  await mount();
  await save();
  await save();
  mockUri = 'file://b.jpg';
  await act(async () => { tree.root.find((n) => n.props.accessibilityLabel === 'Choose from library' && !!n.props.onPress).props.onPress(); });
  await act(async () => { tree.root.find((n) => (n.type as unknown) === 'SheetModal').props.onClosed(); });
  await settle();
  await save();
  const ids = mockAdd.mock.calls.map((call) => call[2]);
  expect(ids).toHaveLength(3);
  expect(ids[0]).toEqual(expect.any(String));
  expect(ids[1]).toBe(ids[0]);
  expect(ids[2]).not.toBe(ids[0]);
});
