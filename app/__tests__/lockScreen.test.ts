/** R2-C-01, C-03: the lock is drawn in a window above pages and sheets. */
import { createElement } from 'react';
import { Modal, Platform } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import AppLockSettings from '../app/settings/app-lock';
import { LockGate, LockScreen } from '../src/components/LockScreen';

let mockLocked = true;
let mockCover = false;
jest.mock('react-native-screens', () => ({ FullWindowOverlay: 'FullWindowOverlay' }));
jest.mock('../src/lib/appLock', () => ({
  useAppLockWatcher: () => {}, useIsLocked: () => mockLocked, useShouldCover: () => mockCover,
  authenticate: jest.fn(async () => false), biometryMethod: jest.fn(async () => 'generic'),
}));
jest.mock('../src/lib/review', () => ({ noteFirstLaunch: jest.fn() }));
jest.mock('../src/ui', () => ({ Body: () => null, Button: () => null, Caption: () => null, Card: () => null, H1: () => null, PressableScale: () => null, Screen: 'Screen' }));
jest.mock('../src/components/SwitchRow', () => ({ SwitchRow: 'SwitchRow' }));
jest.mock('../src/components/PlaceholderScreen', () => ({ BackRow: () => null }));
jest.mock('../src/theme/appearanceStore', () => ({
  REQUIRE_AFTER: [], setHidePreviews: () => {}, setRequireAfter: () => {},
  useHidePreviews: () => true, useLockEnabled: () => true, useRequireAfter: () => 'immediate',
}));
let mockCanHide = true;
jest.mock('../modules/fold-state', () => ({ isRecentsPreviewSupported: () => mockCanHide }));
jest.mock('../src/components/Mochi', () => ({ Mochi: () => null }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {} }) }));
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
