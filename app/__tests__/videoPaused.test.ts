// Sending videos paused by the server (storage watch): the record page, the review page and a refused upload.
import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { createVideoOutbox } from '../src/lib/videoOutbox';
import { classifySendError } from '../src/lib/videoLogic';
import { friendlyError } from '../src/lib/errors';
import { video } from '../src/i18n/video';

let mockPaused = true;
const mockReplace = jest.fn();
let mockUploadStatus = 400;
const mockSend = jest.fn(async () => 'paused');

jest.mock('react-native', () => {
  const R = jest.requireActual('react');
  const el = (name: string) => ({ children, ...p }: { children?: unknown }) => R.createElement(name, p, children);
  return {
    ActivityIndicator: el('ActivityIndicator'), ScrollView: el('ScrollView'), Text: el('Text'), TextInput: el('TextInput'), View: el('View'),
    AppState: { addEventListener: () => ({ remove() {} }) }, BackHandler: { addEventListener: () => ({ remove() {} }) },
    Keyboard: { addListener: () => ({ remove() {} }), metrics: () => undefined }, Platform: { OS: 'ios' },
    useWindowDimensions: () => ({ width: 400, height: 800, fontScale: 1 }),
  };
});
jest.mock('../src/ui', () => {
  const R = jest.requireActual('react');
  const el = (name: string) => ({ children, ...p }: { children?: unknown }) => R.createElement(name, p, children);
  return { Body: el('Body'), Button: el('Button'), Card: el('Card'), Chip: el('Chip'), H1: el('H1'), IconButton: el('IconButton'), PressableScale: el('PressableScale'), Screen: el('Screen') };
});
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace }), useLocalSearchParams: () => ({}), useIsFocused: () => true }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Defs: () => null, LinearGradient: () => null, Rect: () => null, Stop: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo', () => ({ useEvent: () => ({ isPlaying: false }) }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({}), VideoView: () => null }));
jest.mock('expo-camera', () => ({ Camera: {}, CameraView: () => null }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: () => {} }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }), onlineManager: { isOnline: () => true }, useQuery: jest.fn() }));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: () => () => {} }));
jest.mock('expo-file-system', () => ({
  Directory: class {}, Paths: {}, UploadType: {},
  File: class { uri = 'f'; createUploadTask() { return { uploadAsync: async () => ({ status: mockUploadStatus, body: 'new row violates row-level security policy' }) }; } delete() {} },
}));
jest.mock('../src/lib/data', () => ({ newId: () => 'id' }));
jest.mock('../src/lib/mmkv', () => {
  const saved = new Map<string, string>();
  return { storage: { getString: (k: string) => saved.get(k), set: (k: string, v: string) => saved.set(k, v), getBoolean: () => true } };
});
jest.mock('../src/lib/supabase', () => ({
  supabaseUrl: '', supabaseAnonKey: '',
  supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'u' }, access_token: 't' } } }) }, rpc: async () => ({ data: { paused: mockPaused }, error: null }) },
}));
jest.mock('../src/sync/realtime', () => ({ qk: { videoState: () => [], videos: () => [] } }));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({ session: { user: { id: 'u' } } }), useMyCouple: () => ({ data: { couple: { id: 'c' }, partner: null } }) }));
jest.mock('../src/i18n', () => ({ useT: () => (k: string) => k }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {} }) }));
jest.mock('../src/theme/haptics', () => ({ haptics: {} }));
jest.mock('../src/lib/goBack', () => ({ goBack: jest.fn() }));
jest.mock('../src/lib/clockFormat', () => ({ formatClockMinutes: () => '', useUses24h: () => true }));
jest.mock('../src/lib/useRepaintFrame', () => ({ ENDED_WITHIN_S: 0, useRepaintFrame: () => {} }));
jest.mock('../src/lib/useTopWhenLocked', () => ({ useTopWhenLocked: () => {} }));
jest.mock('../src/lib/togetherHooks', () => ({ useTick: () => 0 }));
jest.mock('../src/lib/permissions', () => ({}));
jest.mock('../src/lib/videoPick', () => ({}));
jest.mock('../src/lib/videoQuality', () => ({ useHighQuality: () => false }));
jest.mock('../src/components/AppStatusBar', () => ({ AppStatusBar: () => null }));
jest.mock('../src/components/PlaceholderScreen', () => ({ BackRow: () => null }));
jest.mock('../src/components/SwitchRow', () => ({ SwitchRow: () => null }));
jest.mock('../src/components/AuthBits', () => ({ AuthTitle: ({ children }: { children?: unknown }) => children }));
jest.mock('../src/components/KeyboardAvoid', () => ({ KeyboardAvoid: ({ children }: { children?: unknown }) => children, revealScrollY: () => 0 }));
jest.mock('../src/components/Mochi', () => ({ Mochi: () => null }));
jest.mock('../src/components/visit/Sheet', () => ({ Sheet: () => null }));
jest.mock('../src/components/video/Dark', () => ({ DARK: {}, DarkButton: () => null }));
jest.mock('../src/components/video/VideoStage', () => ({ useVideoLayout: () => ({ kind: 'column' }), pictureSize: () => ({}), VideoStage: ({ children }: { children?: unknown }) => children }));
jest.mock('../src/components/video/VideoTrim', () => ({}));

/* eslint-disable @typescript-eslint/no-require-imports */
const real = () => jest.requireActual('../src/lib/videoSend') as typeof import('../src/lib/videoSend');
jest.mock('../src/lib/videoSend', () => ({
  useVideoState: () => ({ data: { enabled: true, premium: false, can_send: true, kept: 0, paused: mockPaused } }),
  useOutbox: () => ({ box: { send: mockSend, update: jest.fn(), remove: jest.fn() }, drafts: [], progress: {} }),
  draftUri: () => 'f',
}));

const draft = { id: 'a', coupleId: 'c', file: 'a.mp4', ms: 5000, note: '', canSave: true, replyTo: null, at: '', state: 'kept' as const };
let tree: ReactTestRenderer;
const show = async (el: ReturnType<typeof h>) => { await act(async () => { tree = create(el); }); };
const texts = () => JSON.stringify(tree.toJSON());
const sendButton = () => tree.root.find((n) => (n.type as unknown) === 'Button' && n.props.title === 'video.review.sendThey');
afterEach(async () => { await act(async () => { tree?.unmount(); }); mockPaused = true; mockUploadStatus = 400; mockSend.mockClear(); });

test('the record page is a quiet page while paused, with a way to the videos', async () => {
  const Record = require('../app/video/record').default;
  await show(h(Record));
  expect(texts()).toContain('video.paused');
  expect(texts()).not.toContain('PressableScale');
  expect(texts()).toContain('video.pausedTitle');
  tree.root.find((n) => (n.type as unknown) === 'Button' && n.props.title === 'video.pausedSee').props.onPress();
  expect(mockReplace).toHaveBeenCalledWith('/video');
});

test('the review page says so and does not start the upload', async () => {
  const { VideoReview } = require('../src/components/video/VideoReview');
  await show(h(VideoReview, { draft, onAgain: () => {} }));
  expect(texts()).toContain('video.paused');
  expect(sendButton().props.disabled).toBe(true);
  await act(async () => { sendButton().props.onPress(); });
  expect(mockSend).not.toHaveBeenCalled();
});

test('a send refused as paused stays on the review page with the same words', async () => {
  mockPaused = false;
  const { VideoReview } = require('../src/components/video/VideoReview');
  await show(h(VideoReview, { draft, onAgain: () => {} }));
  expect(texts()).not.toContain('video.paused');
  await act(async () => { sendButton().props.onPress(); });
  expect(texts()).toContain('video.paused');
});

test.each([[true, 'paused', 'kept'], [false, 'failed', 'failed']])('a refused upload, paused=%s', async (paused, result, state) => {
  mockPaused = paused;
  const box = real().videoOutbox('u');
  box.add({ ...draft, id: `r-${result}`, uploaded: false }, 'kept');
  expect(await box.send(`r-${result}`)).toBe(result);
  expect(box.getView().drafts.find((d) => d.id === `r-${result}`)).toMatchObject({ state, uploaded: false });
  box.remove(`r-${result}`);
});

test('refused by send_video after the upload: kept, and uploaded again next time', async () => {
  let saved = '[]';
  const box = createVideoOutbox({
    load: () => saved, save: (j) => { saved = j; }, upload: async () => {}, send: async () => { throw { message: 'VIDEO_PAUSED' }; },
    removeFile: () => {}, online: () => true, onWifi: () => true, classify: (e) => classifySendError(e, true),
  });
  box.add(draft, 'kept');
  expect(await box.send('a')).toBe('paused');
  expect(box.getView().drafts[0]).toMatchObject({ state: 'kept', uploaded: false });
});

test('the words are the same everywhere', () => {
  expect(friendlyError({ message: 'VIDEO_PAUSED' })).toBe(video.paused);
});
