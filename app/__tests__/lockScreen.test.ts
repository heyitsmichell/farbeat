/** R2-C-01, C-03: the lock is drawn in a window above pages and sheets. It asks again only after a real absence. */
import { createElement } from 'react';
import { AppState, Modal, Platform, type AppStateStatus } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import AppLockSettings from '../app/settings/app-lock';
import { LockGate, LockScreen } from '../src/components/LockScreen';
import { authenticate, type Answer } from '../src/lib/appLock';

let mockLocked = true;
let mockCover = false;
jest.mock('react-native-screens', () => ({ FullWindowOverlay: 'FullWindowOverlay' }));
jest.mock('../src/lib/appLock', () => ({
  useAppLockWatcher: () => {}, useIsLocked: () => mockLocked, useShouldCover: () => mockCover,
  authenticate: jest.fn(async () => 'cancelled'), biometryMethod: jest.fn(async () => 'generic'),
}));
jest.mock('../src/lib/review', () => ({ noteFirstLaunch: jest.fn() }));
jest.mock('../src/ui', () => ({ Body: 'Body', Button: 'Button', Caption: () => null, Card: () => null, H1: () => null, PressableScale: () => null, Screen: 'Screen' }));
jest.mock('../src/components/SwitchRow', () => ({ SwitchRow: 'SwitchRow' }));
jest.mock('../src/components/PlaceholderScreen', () => ({ BackRow: () => null }));
jest.mock('../src/theme/appearanceStore', () => ({
  REQUIRE_AFTER: [], setHidePreviews: () => {}, setRequireAfter: () => {},
  useHidePreviews: () => true, useLockEnabled: () => true, useRequireAfter: () => 'immediate',
}));
let mockCanHide = true;
const mockSetWindowColor = jest.fn();
jest.mock('../modules/fold-state', () => ({ isRecentsPreviewSupported: () => mockCanHide, setWindowColor: (hex: string) => mockSetWindowColor(hex) }));
jest.mock('../src/components/Mochi', () => ({ Mochi: () => null }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: { bg: '#123456', primary: '#abcdef' } }) }));
jest.mock('../src/i18n', () => ({ useT: () => (k: string) => k }));

const os = Platform.OS;
let tree: ReactTestRenderer;
const show = async (platform: typeof Platform.OS) => {
  Platform.OS = platform;
  await act(async () => { tree = create(createElement(LockGate)); });
};
afterEach(async () => { await act(async () => { tree.unmount(); }); Platform.OS = os; mockLocked = true; mockCover = false; mockCanHide = true; });

const overlays = () => tree.root.findAll((n) => (n.type as unknown) === 'FullWindowOverlay');

it('iOS draws the lock in the full window overlay', async () => {
  await show('ios');
  expect(overlays()).toHaveLength(1);
  expect(overlays()[0].findAllByType(LockScreen)).toHaveLength(1);
});

it('iOS draws the app switcher cover there too', async () => {
  mockLocked = false; mockCover = true;
  await show('ios');
  expect(overlays()).toHaveLength(1);
  expect(tree.root.findAllByType(LockScreen)).toHaveLength(0);
});

it('iOS has no overlay when there is nothing to hide', async () => {
  mockLocked = false;
  await show('ios');
  expect(overlays()).toHaveLength(0);
});

it('Android draws the lock in a full screen Modal that Back cannot close', async () => {
  await show('android');
  const modal = tree.root.findByType(Modal);
  expect(modal.props).toMatchObject({ visible: true, statusBarTranslucent: true, navigationBarTranslucent: true });
  await act(async () => { modal.props.onRequestClose(); });
  expect(modal.findAllByType(LockScreen)).toHaveLength(1);
});

it('Android has no Modal when unlocked', async () => {
  mockLocked = false;
  await show('android');
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
});

const switches = async (platform: typeof Platform.OS) => {
  Platform.OS = platform;
  await act(async () => { tree = create(createElement(AppLockSettings)); });
  return tree.root.findAll((n) => (n.type as unknown) === 'SwitchRow').map((n) => [n.props.label, n.props.hint]);
};

it('Android words the lock without Face ID and offers Hide previews from Android 13', async () => {
  expect(await switches('android')).toEqual([
    ['settings.appLock.switchLabel', 'settings.appLock.switchHintAndroid'],
    ['settings.appLock.hideLabel', 'settings.appLock.hideHint'],
  ]);
});

it('old Android has no Hide previews switch', async () => {
  mockCanHide = false;
  expect(await switches('android')).toHaveLength(1);
});

it('iOS keeps its wording and the switch', async () => {
  mockCanHide = false;
  const rows = await switches('ios');
  expect(rows).toHaveLength(2);
  expect(rows[0][1]).toBe('settings.appLock.switchHint');
});

it('Cover and the Android Modal use the theme colour', async () => {
  await show('android');
  expect(tree.root.findByType(Modal).props.backdropColor).toBe('#123456');
  await act(async () => { tree.unmount(); });
  mockLocked = false; mockCover = true;
  await show('ios');
  const cover = overlays()[0].find((n) => (n.type as unknown) === 'View' && n.props.pointerEvents === 'none');
  expect(cover.props.style.backgroundColor).toBe('#123456');
  expect(cover.find((n) => (n.type as unknown) === 'Text').props.style.color).toBe('#abcdef');
});

it.each([['android', [['#123456']]], ['ios', []]] as const)('the window colour is set on Android only: %s', async (platform, calls) => {
  mockSetWindowColor.mockClear();
  await show(platform);
  expect(mockSetWindowColor.mock.calls).toEqual(calls);
});

describe('the question', () => {
  const state = AppState.currentState;
  const ask = authenticate as jest.Mock;
  let listeners: ((s: AppStateStatus) => void)[] = [];
  let answer: (a: Answer) => Promise<void>;
  const go = async (s: AppStateStatus) => {
    AppState.currentState = s;
    await act(async () => { [...listeners].forEach((f) => f(s)); });
  };
  const later = async (ms: number) => { await act(async () => { jest.advanceTimersByTime(ms); }); };
  const texts = (type: string) => tree.root.findAll((n) => (n.type as unknown) === type);
  const failedShown = () => texts('Body').some((n) => n.props.children === 'lock.failed');

  beforeEach(async () => {
    jest.useFakeTimers({ now: 10_000 });
    listeners = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, f) => {
      listeners.push(f as (s: AppStateStatus) => void);
      return { remove: () => { listeners = listeners.filter((x) => x !== f); } } as ReturnType<typeof AppState.addEventListener>;
    });
    AppState.currentState = 'active';
    ask.mockClear();
    // Every question stays open until the test answers it.
    ask.mockImplementation(() => new Promise<Answer>((r) => { answer = async (a) => { await act(async () => { r(a); }); }; }));
    await act(async () => { tree = create(createElement(LockScreen)); });
  });
  afterEach(() => {
    ask.mockImplementation(async () => 'cancelled');
    jest.useRealTimers(); jest.restoreAllMocks(); AppState.currentState = state;
  });

  it('has one button', () => {
    expect(texts('Button').map((n) => n.props.title)).toEqual(['lock.unlock']);
  });

  it.each([['failed', true], ['cancelled', false], ['interrupted', false]] as const)('%s: failed text %s', async (a, shown) => {
    await answer(a);
    expect(failedShown()).toBe(shown);
  });

  it.each([1000, 60_000])('left during the question, answered in the background, back after %i ms: asks once more', async (away) => {
    await go('background');
    await answer('cancelled');
    await later(away);
    await go('active');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('Cancel without leaving does not ask again', async () => {
    await answer('cancelled');
    await later(5000);
    await go('inactive'); await go('active');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('old Android PIN page: an answer just before the return does not ask again', async () => {
    await go('background');
    await answer('cancelled');
    await later(999);
    await go('active');
    await later(5000);
    await go('active');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('interrupted after the return asks again exactly once', async () => {
    await go('background'); await go('active');
    await answer('interrupted');
    expect(ask).toHaveBeenCalledTimes(2);
    await answer('interrupted');
    await go('active');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('taken away by the system: a quick return still asks again', async () => {
    await go('background');
    await answer('interrupted');
    await later(200);
    await go('active');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('cancelled after the return does not ask again', async () => {
    await go('background'); await go('active');
    await answer('cancelled');
    await later(5000);
    await go('active');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('never opens a second question while one is open', async () => {
    await go('background'); await later(5000); await go('active');
    await act(async () => { texts('Button')[0].props.onPress(); });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('stops listening when it goes', async () => {
    await act(async () => { tree.unmount(); });
    expect(listeners).toHaveLength(0);
  });
});
