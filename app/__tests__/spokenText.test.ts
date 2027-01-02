// What a screen reader gets on Help, Notifications and the end of a listening session, drawn for real:
// only the server, navigation and native parts are stand-ins.
import { createElement as h, type ComponentType } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { ListenEnded } from '../src/lib/listen';

jest.mock('lucide-react-native', () => new Proxy({ __esModule: true }, { get: (t: any, k: string) => (k in t ? t[k] : (t[k] = () => null)) }));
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
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }), router: { canGoBack: () => true, back: jest.fn(), replace: jest.fn() },
}));
jest.mock('../src/components/PlaceholderScreen', () => ({ BackRow: () => null }));
jest.mock('../src/lib/AppProvider', () => ({ useMyCouple: () => ({ data: { partner: { display_name: 'Mika' } } }) }));
jest.mock('../src/lib/phase2Hooks', () => ({ useMyProfile: () => ({ data: null }) }));
jest.mock('../src/lib/videoSend', () => ({ useVideoState: () => ({ data: null }) }));
jest.mock('../src/lib/prefsSync', () => ({ useNotifyPrefs: () => ({}), useUrgentBreaksQuiet: () => false, setNotifyCategory: jest.fn(), setUrgentBreaksQuiet: jest.fn() }));
let mockStatus = 'undetermined';
const mockRequest = jest.fn(async () => 'granted');
const mockOpen = jest.fn(async () => undefined);
jest.mock('../src/lib/notifications', () => ({ getNotificationStatus: async () => mockStatus, requestNotifications: () => mockRequest(), openSystemSettings: () => mockOpen() }));
jest.mock('../src/lib/listenApi', () => ({ saveListen: jest.fn() }));
jest.mock('../src/components/ProMomentSheet', () => ({ useProGate: () => ({ check: () => true, handleError: () => false, sheet: null }) }));
jest.mock('../src/components/ProBits', () => ({ ProChip: () => null }));

/* eslint-disable @typescript-eslint/no-require-imports */
const Help = () => h(require('../app/settings/help').default as ComponentType);
const Notifications = () => h(require('../app/settings/notifications').default as ComponentType);
const Ended = (p: { summary: ListenEnded }) => h(require('../src/components/listen/SessionEnded').SessionEnded, { ...p, queueRemaining: 0, onBack: () => undefined });
/* eslint-enable @typescript-eslint/no-require-imports */

jest.setTimeout(20_000); // the first test also loads the whole screen
let tree: ReactTestRenderer | null = null;
const show = async (node: ReturnType<typeof h>) => { await act(async () => { tree = create(node); }); };
const text = (n: ReactTestInstance) => [n.props.children].flat(9).filter((x) => typeof x === 'string').join('');
const texts = () => tree!.root.findAll((n) => (n.type as unknown) === 'Text');
const pressable = (label: string) => tree!.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const press = async (label: string) => { await act(async () => { pressable(label).props.onPress(); }); };
/** Words inside a view with its own label are never read out: the label is read in their place. */
const hiddenByLabel = (n: ReactTestInstance) => { for (let p = n.parent; p; p = p.parent) if (p.props.accessibilityLabel) return true; return false; };

beforeEach(() => { mockStatus = 'undetermined'; mockRequest.mockClear(); mockOpen.mockClear(); });
afterEach(async () => { await act(async () => { tree?.unmount(); }); tree = null; });

describe('Help and contact', () => {
  it('lets a screen reader read an opened answer (QA-P2-388)', async () => {
    await show(h(Help));
    const answer = () => texts().filter((n) => text(n).startsWith('Add the Farbeat widget'));
    expect(answer()).toHaveLength(0);
    await press('Widgets. Closed');
    expect(answer()).toHaveLength(1);
    expect(hiddenByLabel(answer()[0])).toBe(false);
    await press('Widgets. Open');
    expect(answer()).toHaveLength(0);
  });
  it('keeps one answer open at a time', async () => {
    await show(h(Help));
    await press('Widgets. Closed');
    await press('Farbeat Pro. Closed');
    expect(pressable('Widgets. Closed')).toBeTruthy();
    expect(texts().filter((n) => text(n).startsWith('One subscription covers'))).toHaveLength(1);
  });
});

describe('Notifications are off', () => {
  it('says what the button does before the phone was ever asked (QA-P2-391)', async () => {
    await show(h(Notifications));
    expect(texts().map(text)).toContain('Turn on');
    await press('Notifications are off on this phone. Turn on');
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockOpen).not.toHaveBeenCalled();
  });
  it('says Open Settings once the phone said no', async () => {
    mockStatus = 'denied';
    await show(h(Notifications));
    expect(texts().map(text)).toContain('Open Settings');
    await press('Notifications are off on this phone. Open Settings');
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('The end of a listening session', () => {
  const play = { outcome: 'played', hearts: 0, title: 'Song' } as unknown as ListenEnded['plays'][number];
  const line = async (minutes: number, songs: number) => {
    const start = Date.UTC(2027, 0, 2, 6);
    await show(h(Ended, { summary: { session_id: 's', started_at: new Date(start).toISOString(), ended_at: new Date(start + minutes * 60_000).toISOString(), plays: Array(songs).fill(play) } }));
    const found = texts().map(text).find((x) => x.includes(' together · '));
    await act(async () => { tree!.unmount(); });
    return found;
  };
  it('counts one minute and one song as one (QA-P2-390)', async () => {
    expect(await line(1, 1)).toBe('1 minute together · 1 song');
    expect(await line(1, 3)).toBe('1 minute together · 3 songs');
    expect(await line(42, 1)).toBe('42 minutes together · 1 song');
    expect(await line(42, 9)).toBe('42 minutes together · 9 songs');
    expect(await line(0, 0)).toBe('0 minutes together · 0 songs');
  });
});
