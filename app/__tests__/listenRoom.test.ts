// The listening room, drawn for real: the live channel, the video and the server are stand-ins.
import { createElement as h, type ComponentType } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

jest.mock('lucide-react-native', () => new Proxy({ __esModule: true }, { get: (t: any, k: string) => (k in t ? t[k] : (t[k] = () => null)) }));
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Defs: () => null, LinearGradient: () => null, Rect: () => null, Stop: () => null }));
jest.mock('react-native-reanimated', () => {
  const { View, Text } = jest.requireActual('react-native');
  const value = (v: unknown) => ({ value: v });
  const chain: any = new Proxy(() => chain, { get: () => chain });
  return { __esModule: true, default: { View, Text }, FadeInDown: chain, Easing: chain, useReducedMotion: () => true, useSharedValue: value, useAnimatedStyle: (f: () => object) => f(), withTiming: (v: unknown) => v, withSpring: (v: unknown) => v, withRepeat: (v: unknown) => v, withSequence: (v: unknown) => v };
});
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View, useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) }));
jest.mock('../src/theme/haptics', () => ({ haptics: { press: jest.fn() } }));
jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
jest.mock('../src/lib/mmkv', () => {
  const storage = { getString: () => undefined, getBoolean: () => undefined, set: jest.fn(), remove: jest.fn() };
  return { storage, prefs: { getString: storage.getString, getBool: storage.getBoolean, set: storage.set, remove: storage.remove } };
});
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }), useFocusEffect: (f: () => void) => jest.requireActual('react').useEffect(f, [f]),
}));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: () => undefined }));
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: () => () => undefined } }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock('../src/components/KeyboardAvoid', () => ({ KeyboardAvoid: jest.requireActual('react-native').View }));
jest.mock('../src/components/PlaceholderScreen', () => ({ BackRow: () => null }));
jest.mock('../src/components/listen/RoomQueue', () => ({ RoomQueue: () => null }));
jest.mock('../src/components/listen/SessionEnded', () => ({ SessionEnded: () => null }));
jest.mock('../src/components/listen/JamSheet', () => ({ JamSheet: () => null }));
jest.mock('../src/components/listen/AddSongPanel', () => ({ AddSongPanel: () => null }));
const mockLoad = jest.fn();
jest.mock('../src/components/listen/YouTubeRoomPlayer', () => {
  const React = jest.requireActual('react');
  return { YouTubeRoomPlayer: ({ ref, onEvent }: any) => {
    React.useImperativeHandle(ref, () => ({ load: mockLoad, play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(), reload: jest.fn() }));
    React.useEffect(() => { onEvent({ type: 'ready' }); }, []);
    return null;
  } };
});
jest.mock('../src/components/ProMomentSheet', () => ({ useProGate: () => ({ check: () => true, handleError: () => false, sheet: null }) }));
jest.mock('../src/lib/useFold', () => ({ useFold: () => ({ tabletop: false, hingeX: null, state: null }) }));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({ session: { user: { id: 'ada' } } }), useMyCouple: () => ({ data: { couple: { id: 'c1' }, partner: { id: 'bo', display_name: 'Bo' } } }) }));
const mockSong = { id: 'q1', video_id: 'aqz-KE-bpKQ', title: 'Our song', added_by: 'ada', note: null, thumb: null, position: 1, created_at: '' };
const mockRoomData = { data: { items: [mockSong], nextPick: null }, refetch: jest.fn() };
jest.mock('../src/lib/listenHooks', () => ({ useListenQueue: () => mockRoomData, useListenDate: () => ({ data: null }), listenQk: { queue: ['q'] } }));
jest.mock('../src/sync/realtime', () => ({ onCoupleEvent: () => () => undefined }));

/** One room channel: what I told it, what Bo is, and the handlers the page put on it. */
type Room = { state: Record<string, { state: string }[]>; h: Record<string, (x?: unknown) => void>; sent: any[]; status: (s: string) => void };
const mockRooms: Room[] = [];
let mockBo = 'here';
jest.mock('../src/lib/listenApi', () => ({
  startListen: async () => ({ session_id: 's1' }), listenClock: async () => Date.now(), listenBegan: async () => '', listenMark: async () => undefined, endListen: jest.fn(), listenHeart: jest.fn(),
  releaseListenChannel: jest.fn(), removeListenChannel: async () => undefined,
  acquireListenChannel: async () => {
    const room: Room = { state: { bo: [{ state: mockBo }] }, h: {}, sent: [], status: () => undefined };
    const channel = {
      state: 'joined', presenceState: () => room.state, subscribe: (f: (s: string) => void) => { room.status = f; f('SUBSCRIBED'); },
      track: async (p: { state: string }) => { room.state.ada = [p]; setTimeout(() => room.h.presence?.(), 0); return 'ok'; },
      send: async (m: unknown) => { room.sent.push(m); return 'ok'; },
    };
    mockRooms.push(room);
    return { channel, handlers: room.h, reused: false };
  },
}));

jest.setTimeout(20_000); // the first test also loads the whole screen
let tree: ReactTestRenderer | null = null;
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const open = async () => { await act(async () => { tree = create(h(require('../app/listen/index').default as ComponentType)); }); await settle(); };
const words = () => tree!.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat(9).filter((x) => typeof x === 'string').join('')).join('|');
const button = (title: string): ReactTestInstance | undefined => tree!.root.findAll((n) => n.props.title === title && typeof n.props.onPress === 'function')[0];
const tapReady = async () => { await act(async () => { button('I’m ready')!.props.onPress(); }); await settle(); };
const room = () => mockRooms[mockRooms.length - 1];
const bo = async (state: string) => { mockBo = state; room().state.bo = [{ state }]; await act(async () => { room().h.presence(); }); await settle(); };
const starts = () => mockRooms.flatMap((r) => r.sent).filter((m) => m.payload?.action === 'start');

beforeEach(() => { mockRooms.length = 0; mockBo = 'here'; mockLoad.mockClear(); });
afterEach(async () => { await act(async () => { tree?.unmount(); }); tree = null; });

describe('The listening room, before both are ready (QA-P2-389)', () => {
  it('waits for the partner and doesn’t say a song is playing', async () => {
    await open();
    expect(words()).toContain('Starting together');
    await tapReady();
    expect(words()).toContain('Starting together');
    expect(button('Waiting for Bo…')?.props.disabled).toBe(true);
    expect(words()).not.toContain('NOW PLAYING');
    expect(starts()).toHaveLength(0);
    expect(mockLoad.mock.calls.every((call) => call[2] === false)).toBe(true); // the video is put in place, not played
  });
  it('goes on to the song once both are ready', async () => {
    await open();
    await tapReady();
    await bo('ready');
    expect(starts()).toHaveLength(1);
    expect(words()).toContain('NOW PLAYING');
    expect(words()).toContain('Our song');
    expect(words()).not.toContain('Starting together');
    expect(button('Waiting for Bo…')).toBeUndefined();
  });
  it('asks for the ready tap again after a short loss of the connection, so nobody waits for ever', async () => {
    await open();
    await tapReady();
    await act(async () => { room().status('CHANNEL_ERROR'); });
    await settle(1500);
    expect(mockRooms).toHaveLength(2);
    expect(button('Waiting for Bo…')).toBeUndefined();
    expect(button('I’m ready')?.props.disabled).toBe(false);
    await tapReady();
    await bo('ready');
    expect(starts()).toHaveLength(1);
    expect(words()).toContain('NOW PLAYING');
  });
});
