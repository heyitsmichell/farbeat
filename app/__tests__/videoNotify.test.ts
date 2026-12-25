// Settings > Notifications, drawn for real: the Little videos switch.
import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

let mockVideos = false;
const mockSet = jest.fn();
jest.mock('lucide-react-native', () => ({ BellOff: () => null, ChevronRight: () => null, Moon: () => null }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../src/ui', () => {
  const pass = ({ children }: { children?: unknown }) => children ?? null;
  return { Body: pass, Caption: pass, Card: pass, H1: pass, PressableScale: pass, Screen: pass };
});
jest.mock('../src/components/PlaceholderScreen', () => ({ BackRow: () => null }));
jest.mock('../src/lib/notifications', () => ({ getNotificationStatus: async () => 'granted', requestNotifications: jest.fn(), openSystemSettings: jest.fn() }));
jest.mock('../src/lib/AppProvider', () => ({ useMyCouple: () => ({ data: { partner: { display_name: 'Mika' } } }) }));
jest.mock('../src/lib/phase2Hooks', () => ({ useMyProfile: () => ({ data: null }) }));
jest.mock('../src/lib/videoSend', () => ({ useVideoState: () => ({ data: { enabled: mockVideos } }) }));
jest.mock('../src/lib/clockFormat', () => ({ formatClockMinutes: () => '', useUses24h: () => true }));
jest.mock('../src/lib/prefsSync', () => ({ setNotifyCategory: (...a: unknown[]) => mockSet(...a), setUrgentBreaksQuiet: jest.fn(), useNotifyPrefs: () => ({}), useUrgentBreaksQuiet: () => true }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {} }) }));
jest.mock('../src/i18n', () => ({ useT: () => (k: string) => k }));

let tree: ReactTestRenderer;
const show = async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Screen = require('../app/settings/notifications').default;
  await act(async () => { tree = create(h(Screen)); });
};
const row = () => tree.root.findAll((n) => n.props.accessibilityLabel === 'Little videos' && typeof n.props.onPress === 'function');
afterEach(async () => { await act(async () => { tree.unmount(); }); });

it('shows no Little videos row while videos are off for this couple', async () => {
  mockVideos = false;
  await show();
  expect(row()).toHaveLength(0);
});

it('shows the row when they are on, and switching it saves notify.videos', async () => {
  mockVideos = true;
  await show();
  expect(row()[0].props.accessibilityHint).toBe('When Mika sends one.');
  await act(async () => { row()[0].props.onPress(); });
  expect(mockSet).toHaveBeenCalledWith('videos', false);
});

it('the server accepts every pref key and notify category the app sends', () => {
  const { readFileSync, readdirSync } = jest.requireActual('fs');
  const { join } = jest.requireActual('path');
  const { NOTIFY_CATEGORIES, PREF_KEYS } = jest.requireActual('../src/lib/prefsLogic');
  const dir = join(__dirname, '../../supabase/migrations');
  const sql: string = readdirSync(dir).sort().map((f: string) => readFileSync(join(dir, f), 'utf8'))
    .filter((s: string) => s.includes('function public.set_my_prefs(')).pop();
  const body = sql.slice(sql.indexOf('function public.set_my_prefs('));
  const list = (re: RegExp) => (body.match(re)?.[1].match(/\w+/g) ?? []).sort();
  expect(list(/\bk not in \(([^)]*)\)/)).toEqual([...PREF_KEYS].sort());
  expect(list(/\bnk in \(([^)]*)\)/)).toEqual([...NOTIFY_CATEGORIES].sort());
});
