/** QA-P2-282: what failed at an offline start runs again, until it has worked. QA-P2-271: a partner without a name. */
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { onlineManager } from '@tanstack/react-query';
import { AppProvider } from '../src/lib/AppProvider';
import { en } from '../src/i18n/en';

const mockAuth: ((e: string, s: unknown) => void)[] = [];
const mockSession = { user: { id: 'me' } };
let mockPrefsError: unknown = null;
let mockPrefsRow: unknown = null;
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn(() => () => {}) }));
jest.mock('../src/lib/supabase', () => ({
  readStoredSession: jest.fn(),
  supabase: {
    auth: {
      getSession: jest.fn(), startAutoRefresh: jest.fn(), stopAutoRefresh: jest.fn(),
      onAuthStateChange: (f: (e: string, s: unknown) => void) => { mockAuth.push(f); return { data: { subscription: { unsubscribe: () => { mockAuth.splice(mockAuth.indexOf(f), 1); } } } }; },
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mockPrefsRow, error: mockPrefsError }) }) }) }),
  },
}));
jest.mock('../src/lib/firstSession', () => ({ loadFirstSession: (_g: unknown, _r: unknown, done: (s: unknown) => void) => { done(mockSession); return () => {}; } }));
jest.mock('../src/lib/purchases', () => ({ configurePurchases: jest.fn(), identifyPurchaser: jest.fn(async () => null), logOutPurchaser: jest.fn(async () => {}) }));
jest.mock('../src/lib/data', () => ({ fetchMyCouple: jest.fn(async () => ({ couple: { id: 'c', status: 'active' }, partner: { id: 'p', display_name: '' } })) }));
jest.mock('../src/lib/listenApi', () => ({ disposeListenChannel: jest.fn(async () => {}) }));
jest.mock('../src/lib/mapStore', () => ({ forgetMaps: jest.fn() }));
jest.mock('../src/lib/pendingCity', () => ({ forgetPendingCities: jest.fn() }));
jest.mock('../src/gate', () => ({ setPendingInvite: jest.fn() }));
jest.mock('../src/sync/realtime', () => ({ subscribeCouple: () => () => {} }));
jest.mock('../src/sync/outboxClient', () => ({ flushOutbox: jest.fn(), setOutboxUser: jest.fn(async () => {}), startOutboxTriggers: () => () => {}, wipeOutbox: jest.fn(async () => {}) }));
jest.mock('../src/lib/useWidgetSync', () => ({ useWidgetSync: jest.fn() }));
jest.mock('../src/lib/useDistanceWidget', () => ({ useDistanceWidget: jest.fn() }));
jest.mock('../src/lib/useUnpairedWidgets', () => ({ useClearWidgetsWhenUnpaired: jest.fn() }));
jest.mock('../src/widgets/credentials', () => ({ ensureWidgetCredentials: jest.fn(async () => {}), signOutWidgets: jest.fn(async () => {}), widgetsSignedIn: jest.fn() }));
jest.mock('../src/theme/haptics', () => ({ haptics: {} }));
jest.mock('../src/lib/phase2Api', () => ({ fetchMySharingPrefs: jest.fn(async () => null), resetAcks: jest.fn() }));
jest.mock('../src/sync/presence', () => ({ setSharePresence: jest.fn() }));
jest.mock('../src/lib/prefsSync', () => ({ clearLocalPrefs: jest.fn(), hydratePrefs: jest.fn(async () => false), startPrefsFlushOnBackground: jest.fn() }));
jest.mock('../src/lib/pushRegistration', () => ({ registerPushIfGranted: jest.fn() }));
jest.mock('../src/i18n', () => ({ t: (k: string) => k.split('.').reduce((o: any, p) => o?.[p], require('../src/i18n/en').en) }));

const push = require('../src/lib/pushRegistration').registerPushIfGranted as jest.Mock;
const hydrate = require('../src/lib/prefsSync').hydratePrefs as jest.Mock;
const identify = require('../src/lib/purchases').identifyPurchaser as jest.Mock;
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const emit = async (e: string, s: unknown = mockSession) => { await act(async () => { [...mockAuth].forEach((f) => f(e, s)); }); await settle(); };
let tree: ReactTestRenderer;
const start = async () => { await act(async () => { tree = create(createElement(AppProvider, null, null)); }); await settle(); };
afterEach(async () => { await act(async () => { tree.unmount(); }); jest.clearAllMocks(); onlineManager.setOnline(true); });

it('runs what failed again, then stops', async () => {
  mockPrefsError = { message: 'offline' };
  push.mockResolvedValue({ ok: false, reason: 'error' });
  await start();
  expect([push, identify, hydrate].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);

  await emit('TOKEN_REFRESHED'); // still no network
  expect(push).toHaveBeenCalledTimes(2);
  expect(hydrate).toHaveBeenCalledTimes(2);
  expect(identify).toHaveBeenCalledTimes(1); // it had worked

  mockPrefsError = null;
  push.mockResolvedValue({ ok: true, token: 'x' });
  await act(async () => { onlineManager.setOnline(false); onlineManager.setOnline(true); });
  await settle();
  expect(push).toHaveBeenCalledTimes(3);
  const prefsCalls = hydrate.mock.calls.length;

  await emit('TOKEN_REFRESHED');
  expect(push).toHaveBeenCalledTimes(3);
  expect(hydrate).toHaveBeenCalledTimes(prefsCalls);
});

it('loads saved preferences again when the first tries failed although the server has them', async () => {
  mockPrefsError = null; mockPrefsRow = { prefs: { theme: 'dusk' } };
  push.mockResolvedValue({ ok: true, token: 'x' });
  await start();
  expect(hydrate).toHaveBeenCalledTimes(2);
  hydrate.mockResolvedValueOnce(true);
  await emit('TOKEN_REFRESHED');
  expect(hydrate).toHaveBeenCalledTimes(3);
  await emit('TOKEN_REFRESHED');
  expect(hydrate).toHaveBeenCalledTimes(3);
  mockPrefsRow = null;
});

it('nothing runs again after sign-out', async () => {
  mockPrefsError = { message: 'offline' };
  push.mockResolvedValue({ ok: false, reason: 'error' });
  await start();
  await emit('SIGNED_OUT', null);
  await act(async () => { onlineManager.setOnline(false); onlineManager.setOnline(true); });
  await emit('TOKEN_REFRESHED', null);
  expect(push).toHaveBeenCalledTimes(1);
});

it('names a partner without a name from i18n in the widgets', async () => {
  push.mockResolvedValue({ ok: true, token: 'x' });
  await start();
  expect(require('../src/widgets/credentials').ensureWidgetCredentials).toHaveBeenCalledWith(en.map.list.them);
});

it('forgets a waiting invite code at sign-out (R2-C-13)', async () => {
  const setInvite = require('../src/gate').setPendingInvite as jest.Mock;
  push.mockResolvedValue({ ok: true, token: 'x' });
  await start();
  expect(setInvite).not.toHaveBeenCalled();
  await emit('SIGNED_OUT', null);
  expect(setInvite).toHaveBeenCalledWith(null);
});

