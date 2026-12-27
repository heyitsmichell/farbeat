// Received pictures and videos on a phone that warns about sensitive content: a fake checker stands in for Apple's.
import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { createSensitive, isOwnPath } from '../src/lib/sensitiveStore';
import { doodleWidgetJson } from '../src/lib/widgetBackground';
import type { Policy } from '../modules/sensitive-check';

let mockPolicy: Policy = 'simple';
let mockAnswer: (uri: string) => Promise<boolean>;
const mockCheck = jest.fn((uri: string) => mockAnswer(uri));
let mockFolder = true; // left over from the last run
const mockDeleted = jest.fn();
const mockPush = jest.fn();
const mockDownload = jest.fn(async () => {});

jest.mock('../modules/sensitive-check', () => ({ policy: () => mockPolicy, checkImage: (u: string) => mockCheck(u), checkVideo: (u: string) => mockCheck(u) }));
jest.mock('../modules/couple-widget-actions', () => ({}));
jest.mock('../src/lib/togetherApi', () => ({}));
jest.mock('../src/lib/songsApi', () => ({}));
jest.mock('../src/lib/coupleSnapshot', () => ({}));
jest.mock('expo-notifications', () => ({}));
jest.mock('react-native', () => {
  const R = jest.requireActual('react');
  const el = (name: string) => ({ children, ...p }: { children?: unknown }) => R.createElement(name, p, children);
  return {
    ActivityIndicator: el('ActivityIndicator'), FlatList: ({ data, renderItem }: { data: unknown[]; renderItem: (a: { item: unknown; index: number }) => unknown }) => data.map((item, index) => renderItem({ item, index })), Image: el('Image'), ScrollView: el('ScrollView'), Text: el('Text'), TextInput: el('TextInput'), View: el('View'),
    AccessibilityInfo: { announceForAccessibility() {} }, AppState: { addEventListener: () => ({ remove() {} }) }, Linking: { openURL: async () => {} },
    Platform: { OS: 'ios' }, useWindowDimensions: () => ({ width: 400, height: 800, fontScale: 1 }),
  };
});
jest.mock('expo-file-system', () => ({
  Paths: {}, Directory: class { get exists() { return mockFolder; } create() { mockFolder = true; } delete() { mockFolder = false; mockDeleted(); } },
  File: class { uri: string; static downloadFileAsync(): Promise<void> { return mockDownload(); } constructor(_d: unknown, name: string) { this.uri = `file:///${name}`; } },
}));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }), useMyCouple: () => ({ data: { partner: { display_name: 'Mika' } } }) }));
jest.mock('../src/i18n', () => ({ useT: () => (k: string) => k }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {} }) }));
jest.mock('../src/theme/haptics', () => ({ haptics: {} }));
jest.mock('../src/ui', () => {
  const R = jest.requireActual('react');
  const el = (name: string) => ({ children, ...p }: { children?: unknown }) => R.createElement(name, p, children);
  return { Body: el('Body'), Button: el('Button'), H1: el('H1'), PressableScale: el('PressableScale'), Screen: el('Screen'), StickerTile: el('StickerTile'), TileText: el('TileText') };
});
jest.mock('../src/components/dates/live/Bits', () => ({ LinkButton: 'LinkButton' }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), useLocalSearchParams: () => ({ id: 'v1' }), useIsFocused: () => true, useFocusEffect: () => {} }));
// The player page's other parts.
jest.mock('expo', () => ({ useEventListener: () => {} }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({ pause() {} }), VideoView: 'VideoView' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../src/lib/errors', () => ({}));
jest.mock('../src/lib/goBack', () => ({ goBack: jest.fn() }));
jest.mock('../src/lib/permissions', () => ({}));
jest.mock('../src/lib/useTopWhenLocked', () => ({ useTopWhenLocked: () => {} }));
jest.mock('../src/lib/useRepaintFrame', () => ({ useRepaintFrame: () => {} }));
jest.mock('../src/lib/videoSend', () => ({ useVideos: () => ({ data: [{ id: 'v1', sender_id: 'them', storage_path: 'c/them/v.mp4', duration_ms: 5000, note: '', watched: false }] }) }));
jest.mock('../src/lib/videoWatch', () => ({ useKeepAndSave: () => ({ news: null, busy: null, limit: null }), useRefreshVideos: () => () => {}, videoUrl: async () => 'https://v' }));
jest.mock('../src/components/AppStatusBar', () => ({ AppStatusBar: () => null }));
jest.mock('../src/components/video/Dark', () => ({ DARK: {}, DarkButton: 'DarkButton' }));
jest.mock('../src/components/video/KeepLimitSheet', () => ({ KeepLimitSheet: () => null }));
jest.mock('../src/components/video/VideoCover', () => ({ VideoCover: 'VideoCover' }));
jest.mock('../src/components/video/VideoStage', () => ({
  useVideoLayout: () => ({ kind: 'column' }), pictureSize: () => ({}),
  VideoStage: ({ picture, children }: { picture: unknown; children?: unknown }) => [picture, children],
}));
// The past dates page.
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: { 'c/them/date.jpg': 'https://signed' } }) }));
jest.mock('../src/lib/datesHooks', () => ({ usePastDates: () => ({ data: { count: 1, dates: [{ id: 'd', kit_id: null, title: 'Picnic', started_at: '2026-12-01', caption: null, storage_path: 'c/them/date.jpg' }] } }), useDateNights: () => ({}) }));
jest.mock('../src/lib/memoriesApi', () => ({ memoryIdForPhoto: async () => 'm1', memoryPhotoUrls: async () => ({}) }));
jest.mock('../src/lib/pro', () => ({ useIsLive: () => false }));
jest.mock('../src/lib/visitLogic', () => ({ datePartsOf: () => ({}) }));
jest.mock('../src/components/visit/format', () => ({ dayText: () => '' }));
jest.mock('../src/components/PlaceholderScreen', () => ({ BackRow: () => null }));
jest.mock('../src/components/dates/DateProSheet', () => ({ DateProSheet: () => null }));
jest.mock('../src/components/dates/KitCards', () => ({ Tag: () => null }));
jest.mock('../src/components/dates/Loading', () => ({ QueryNotice: () => null }));
jest.mock('../src/components/dates/look', () => ({ kitLook: () => ({}) }));
jest.mock('../src/components/safety/ReportSheet', () => ({ ReportSheet: () => null }));
jest.mock('../src/components/visit/Sheet', () => ({ Sheet: () => null }));

/* eslint-disable @typescript-eslint/no-require-imports */
const flush = () => act(async () => { await new Promise((r) => setImmediate(r)); });
const store = (policy: Policy, check = jest.fn(async () => false), timeoutMs?: number) => ({ check, s: createSensitive({ policy: () => policy, check, timeoutMs }) });

test('a left-over folder is deleted at start, with nothing checked', () => {
  require('../src/lib/checkedCopies');
  expect(mockDeleted).toHaveBeenCalled();
  expect(mockFolder).toBe(false);
});

describe('the store', () => {
  test('policy off does no work', () => {
    const { s, check } = store('off');
    s.start('a', 'file:///a', 'image');
    expect(s.state('a')).toBe('clear');
    expect(check).not.toHaveBeenCalled();
  });

  test.each([[false, 'clear'], [true, 'covered']])('sensitive=%s is %s, with one check per item', async (bad, state) => {
    const { s, check } = store('simple', jest.fn(async () => bad));
    s.start('a', 'file:///a', 'image'); s.start('a', 'file:///a', 'image');
    expect(s.state('a')).toBe('checking');
    await flush();
    expect(s.state('a')).toBe(state);
    expect(check).toHaveBeenCalledTimes(1);
  });

  test('no answer in 5 seconds is covered', () => {
    jest.useFakeTimers();
    const { s } = store('simple', jest.fn(() => new Promise<boolean>(() => {})));
    s.start('a', 'file:///a', 'video');
    jest.advanceTimersByTime(4999); expect(s.state('a')).toBe('checking');
    jest.advanceTimersByTime(1); expect(s.state('a')).toBe('covered');
    jest.useRealTimers();
  });

  test('an error is covered, and tried again when the app comes back', async () => {
    const { s, check } = store('simple', jest.fn(async () => { throw new Error('no'); }));
    s.start('a', 'file:///a', 'image');
    await flush();
    expect(s.state('a')).toBe('covered');
    s.refresh();
    expect(s.state('a')).toBe('checking');
    s.start('a', 'file:///a', 'image');
    expect(check).toHaveBeenCalledTimes(2);
  });

  test('show() lasts, but not on a child’s phone', async () => {
    let policy: Policy = 'simple';
    const s = createSensitive({ policy: () => policy, check: async () => true });
    s.start('a', 'file:///a', 'image'); await flush();
    s.show('a');
    s.refresh();
    expect(s.state('a')).toBe('clear');
    policy = 'descriptive'; s.refresh();
    s.start('a', 'file:///a', 'image'); await flush();
    s.show('a');
    expect(s.state('a')).toBe('covered');
  });

  test('only a path under my own folder is mine', () => {
    expect(isOwnPath('c/me/x.jpg', 'me')).toBe(true);
    expect(isOwnPath('c/them/x.jpg', 'me')).toBe(false);
    expect(isOwnPath('c/them/x.jpg', undefined)).toBe(false);
  });

  test('the widget never gets a doodle’s photo', () => {
    expect(doodleWidgetJson({ kind: 'photo', svg: null })).toBe('');
  });
});

describe('on screen', () => {
  let tree: ReactTestRenderer;
  const ui = () => require('../src/components/SensitiveCover') as typeof import('../src/components/SensitiveCover');
  const sensitive = () => (require('../src/lib/useSensitive') as typeof import('../src/lib/useSensitive')).sensitive;
  const show = async (el: ReturnType<typeof h>) => { await act(async () => { tree = create(el); }); };
  const all = (type: string) => tree.root.findAll((n) => (n.type as unknown) === type);
  const image = (path: string) => h(ui().PartnerImage, { path, url: 'https://signed' });
  beforeEach(() => { mockPolicy = 'simple'; mockAnswer = async () => false; sensitive().refresh(); mockCheck.mockClear(); mockDownload.mockClear(); });
  afterEach(async () => { await act(async () => { tree.unmount(); }); });

  test('a received picture is not mounted before the check ends, then the checked copy is', async () => {
    let done: (bad: boolean) => void = () => {};
    mockAnswer = () => new Promise((r) => { done = r; });
    await show(image('c/them/a.jpg'));
    await flush();
    expect(all('Image')).toHaveLength(0);
    await act(async () => { done(false); });
    expect(all('Image')[0].props.source.uri).toBe('file:///c_them_a.jpg');
  });

  test('a small covered one has no picture and no words', async () => {
    mockAnswer = async () => true;
    await show(image('c/them/b.jpg'));
    await flush();
    expect(all('Image')).toHaveLength(0);
    expect(all('Text')).toHaveLength(0);
  });

  test.each([['own', 'simple', 'c/me/c.jpg'], ['policy off', 'off', 'c/them/d.jpg']])('%s: no download, no check', async (_n, policy, path) => {
    mockPolicy = policy as Policy; sensitive().refresh();
    await show(image(path));
    expect(all('Image')[0].props.source.uri).toBe('https://signed');
    expect(mockDownload).not.toHaveBeenCalled();
    expect(mockCheck).not.toHaveBeenCalled();
  });

  test.each([[true, ['sensitive.show']], [false, ['sensitive.help']]])('large cover, canShow=%s', async (canShow, buttons) => {
    await show(h(ui().SensitiveCover, { size: 'photo', canShow }));
    expect(all('Button').map((b) => b.props.title)).toEqual(buttons);
    expect(all('LinkButton')[0].props.title).toBe('sensitive.report');
  });

  test.each([['simple', 'sensitive.show'], ['descriptive', 'sensitive.help']])('the player, %s: no video view until clear', async (policy, second) => {
    mockPolicy = policy as Policy; sensitive().refresh();
    let done: (bad: boolean) => void = () => {};
    mockAnswer = () => new Promise((r) => { done = r; });
    const Watch = require('../app/video/[id]').default;
    await show(h(Watch));
    await flush();
    const titles = () => all('DarkButton').map((b) => b.props.title);
    expect(all('VideoView')).toHaveLength(0);
    expect(titles()).toEqual([]);
    await act(async () => { done(true); });
    expect(all('VideoView')).toHaveLength(0);
    expect(titles()).toEqual(['sensitive.notNow', second]);
    if (policy === 'simple') {
      await act(async () => { all('DarkButton')[1].props.onPress(); });
      expect(all('VideoView')).toHaveLength(1);
    }
  });

  test('sign-out forgets the copies, the results and "Show it"', async () => {
    const { forgetChecked } = require('../src/lib/checkedCopies') as typeof import('../src/lib/checkedCopies');
    mockAnswer = async () => true;
    await show(image('c/them/out.jpg'));
    await flush();
    await act(async () => { sensitive().show('c/them/out.jpg'); });
    expect(all('Image')).toHaveLength(1);
    await act(async () => { tree.unmount(); });
    mockDeleted.mockClear(); mockDownload.mockClear();
    forgetChecked();
    expect(mockDeleted).toHaveBeenCalled();
    expect(sensitive().state('c/them/out.jpg')).toBe('checking');
    await show(image('c/them/out.jpg'));
    await flush();
    expect(mockDownload).toHaveBeenCalledTimes(1);
    expect(all('Image')).toHaveLength(0);
  });

  test('a parent says covered without starting a check', async () => {
    let said = '';
    const Parent = () => { said = ui().useCoveredState().label('c/them/e.jpg', 'Photo', 'Beach'); return null; };
    await show(h(Parent));
    expect(said).toBe('Photo');
    expect(mockCheck).not.toHaveBeenCalled();
    await act(async () => { sensitive().start('c/them/e.jpg', 'file:///e', 'image'); });
    mockAnswer = async () => true;
    await act(async () => { sensitive().reset(); sensitive().start('c/them/e.jpg', 'file:///e', 'image'); });
    expect(said).toBe('sensitive.photoLabel Beach');
  });

  test('a covered past date photo opens its memory', async () => {
    mockAnswer = async () => true;
    const Past = require('../app/dates/past').default;
    await show(h(Past));
    await flush();
    const open = all('PressableScale')[0];
    expect(open.props.accessibilityLabel).toBe('sensitive.photoLabel Picnic');
    await act(async () => { open.props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/memories/m1');
  });
});
