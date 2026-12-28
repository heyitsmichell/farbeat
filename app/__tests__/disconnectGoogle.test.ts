/** Settings > Ways to sign in > Disconnect Google. */
import { createElement } from 'react';
import { Platform, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import SignInMethods from '../app/settings/sign-in-methods';

const mockGoogle = { signOut: jest.fn() };
const mockAuth = { getUserIdentities: jest.fn(), unlinkIdentity: jest.fn(), signOut: jest.fn() };
jest.mock('react-native-nitro-google-signin', () => ({ GoogleOneTapSignIn: mockGoogle }));
jest.mock('../src/lib/supabase', () => ({ supabase: { get auth() { return mockAuth; } } }));
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, getBoolean: () => undefined, getNumber: () => undefined, set: () => {}, remove: () => {}, addOnValueChangedListener: () => ({ remove: () => {} }) }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ canGoBack: () => true, back: () => {}, replace: () => {}, push: () => {} }), useFocusEffect: () => {} }));
jest.mock('lucide-react-native', () => ({ ChevronRight: () => null, Mail: () => null }));
jest.mock('../src/ui', () => ({ Screen: 'Screen', H1: 'H1', Body: 'Body', Caption: 'Caption', Card: 'Card', PressableScale: 'Pressable' }));
jest.mock('../src/components/AuthBits', () => ({ BackButton: 'BackButton', NoteCard: 'NoteCard' }));
jest.mock('../src/components/AuthButtons', () => ({ AppleLogo: () => null, GoogleG: () => null, currentProviders: () => [] }));
jest.mock('../src/components/ConfirmItsYou', () => ({ ConfirmItsYou: () => null }));
jest.mock('../src/components/Mochi', () => ({ Mochi: () => null }));
jest.mock('../src/components/SheetModal', () => ({ SheetModal: (p: { visible: boolean; children: unknown }) => (p.visible ? p.children : null) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../src/lib/windowClass', () => ({ useWindowClass: () => ({ short: false }) }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: { warning: 'warn', textMuted: 'muted' }, mode: 'light' }) }));

const mail = { provider: 'email', identity_id: 'e', identity_data: { email: 'sam@example.com' } };
const goog = { provider: 'google', identity_id: 'g', identity_data: { email: 'sam@gmail.com' } };
const has = (...identities: unknown[]) => ({ data: { identities }, error: null });
const offline = { name: 'AuthRetryableFetchError', status: 0, message: 'Network request failed' };
const OFFLINE = 'You’re offline. Check your connection and try again.';
const FAILED = 'That didn’t go through. Please try again.';

let tree: ReactTestRenderer;
let order: string[];
const os = Platform.OS;
beforeEach(() => {
  jest.resetAllMocks();
  Platform.OS = 'android';
  order = [];
  mockAuth.getUserIdentities.mockResolvedValue(has(mail, goog));
  mockAuth.unlinkIdentity.mockImplementation(async () => { order.push('unlink'); mockAuth.getUserIdentities.mockResolvedValue(has(mail)); return { error: null }; });
  mockAuth.signOut.mockImplementation(async () => { order.push('signOut'); return { error: null }; });
  mockGoogle.signOut.mockImplementation(async () => { order.push('forget'); });
});
afterEach(async () => { await act(async () => { tree?.unmount(); }); Platform.OS = os; });

const mount = async () => { await act(async () => { tree = create(createElement(SignInMethods)); }); };
const button = (label: string) => tree.root.findAll((n) => (n.type as unknown) === 'Pressable' && n.props.accessibilityLabel === label)[0];
const press = async (label: string) => { await act(async () => { button(label)!.props.onPress(); }); };
const texts = () => tree.root.findAllByType(Text).map((n) => n.props.children);
const colourOf = (words: string) => tree.root.findAllByType(Text).find((n) => n.props.children === words)!.props.style.color;
const sheetOpen = () => !!button('Keep it');
const run = async () => { await mount(); await press('Disconnect Google'); await press('Disconnect'); };

it.each([['Google and email', [mail, goog], true], ['Google alone', [goog], false], ['email alone', [mail], false]] as const)('the row with %s: %#', async (_n, ids, shown) => {
  mockAuth.getUserIdentities.mockResolvedValue(has(...ids));
  await mount();
  expect(!!button('Disconnect Google')).toBe(shown);
  expect(sheetOpen()).toBe(false);
});

it('names the email that stays, and Keep it closes without doing anything', async () => {
  await mount(); await press('Disconnect Google');
  expect(texts()).toContain('You can still sign in with sam@example.com. Your other phones and tablets will be signed out of Farbeat.');
  await press('Keep it');
  expect(sheetOpen()).toBe(false);
  expect(order).toEqual([]);
});

it('without an email way in it says so', async () => {
  mockAuth.getUserIdentities.mockResolvedValue(has({ provider: 'apple' }, goog));
  await mount(); await press('Disconnect Google');
  expect(texts()).toContain('You can still sign in another way. Your other phones and tablets will be signed out of Farbeat.');
});

it('signs out the others, unlinks, signs them out again, forgets the Google choice, reloads and says so', async () => {
  await run();
  expect(order).toEqual(['signOut', 'unlink', 'signOut', 'forget']);
  expect(mockAuth.unlinkIdentity).toHaveBeenCalledWith(goog);
  expect(mockAuth.signOut.mock.calls).toEqual([[{ scope: 'others' }], [{ scope: 'others' }]]);
  expect(sheetOpen()).toBe(false);
  expect(button('Disconnect Google')).toBeUndefined();
  expect(colourOf('Google is disconnected.')).toBe('muted');
});

it.each([
  ['an offline answer', () => Promise.resolve({ error: offline }), OFFLINE],
  ['a refusal', () => Promise.resolve({ error: { status: 422, message: 'no' } }), FAILED],
  ['a throw', () => Promise.reject(new Error('boom')), FAILED],
  ['a network throw', () => Promise.reject(new Error('Network request failed')), OFFLINE],
])('unlink with %s: the row stays and the sheet keeps the words', async (_n, answer, words) => {
  mockAuth.unlinkIdentity.mockImplementation(answer);
  await run();
  expect(mockAuth.signOut.mock.calls).toEqual([[{ scope: 'others' }]]);
  expect(button('Disconnect Google')).toBeDefined();
  expect(mockGoogle.signOut).not.toHaveBeenCalled();
  expect(sheetOpen()).toBe(true);
  expect(colourOf(words)).toBe('warn');
  await press('Keep it'); await press('Disconnect Google');
  expect(texts()).not.toContain(words);
});

it('offline already when reading the account', async () => {
  await mount(); await press('Disconnect Google');
  mockAuth.getUserIdentities.mockResolvedValue({ data: null, error: offline });
  await press('Disconnect');
  expect(mockAuth.unlinkIdentity).not.toHaveBeenCalled();
  expect(texts()).toContain(OFFLINE);
});

it.each([
  ['an offline answer', () => Promise.resolve({ error: offline }), OFFLINE],
  ['a refusal', () => Promise.resolve({ error: { status: 500, message: 'no' } }), FAILED],
  ['a throw', () => Promise.reject(new Error('boom')), FAILED],
])('first sign-out of the others gives %s: no unlink, the sheet stays with the error', async (_n, answer, words) => {
  mockAuth.signOut.mockImplementation(answer);
  await run();
  expect(mockAuth.signOut.mock.calls).toEqual([[{ scope: 'others' }]]);
  expect(mockAuth.unlinkIdentity).not.toHaveBeenCalled();
  expect(mockGoogle.signOut).not.toHaveBeenCalled();
  expect(sheetOpen()).toBe(true);
  expect(colourOf(words)).toBe('warn');
});

it.each([
  ['an error', () => Promise.resolve({ error: offline })],
  ['a throw', () => Promise.reject(new Error('boom'))],
])('second sign-out gives %s: still done', async (_n, answer) => {
  mockAuth.signOut.mockResolvedValueOnce({ error: null }).mockImplementationOnce(answer);
  await run();
  expect(mockAuth.signOut.mock.calls).toEqual([[{ scope: 'others' }], [{ scope: 'others' }]]);
  expect(sheetOpen()).toBe(false);
  expect(button('Disconnect Google')).toBeUndefined();
  expect(colourOf('Google is disconnected.')).toBe('muted');
});

it('already disconnected elsewhere: still signs the others out', async () => {
  await mount(); await press('Disconnect Google');
  mockAuth.getUserIdentities.mockResolvedValue(has(mail));
  await press('Disconnect');
  expect(mockAuth.unlinkIdentity).not.toHaveBeenCalled();
  expect(order).toEqual(['signOut', 'forget']);
  expect(texts()).toContain('Google is disconnected.');
});

it('Google is the only way left by now: refused', async () => {
  await mount(); await press('Disconnect Google');
  mockAuth.getUserIdentities.mockResolvedValue(has(goog));
  await press('Disconnect');
  expect(order).toEqual([]);
  expect(texts()).toContain(FAILED);
});

it('a double tap runs once, and nothing closes while busy', async () => {
  let done!: (v: unknown) => void;
  mockAuth.unlinkIdentity.mockReturnValue(new Promise((r) => { done = r; }));
  await mount(); await press('Disconnect Google');
  await act(async () => { const b = button('Disconnect')!; b.props.onPress(); b.props.onPress(); });
  expect(mockAuth.unlinkIdentity).toHaveBeenCalledTimes(1);
  expect(texts()).toContain('Disconnecting…');
  expect(button('Keep it')!.props.disabled).toBe(true);
  await act(async () => { done({ error: null }); });
  expect(mockAuth.signOut).toHaveBeenCalledTimes(2);
});

it('a Google picker that fails to forget changes nothing, and iPhone never calls it', async () => {
  mockGoogle.signOut.mockRejectedValue(new Error('x'));
  await run();
  expect(texts()).toContain('Google is disconnected.');
  await act(async () => { tree.unmount(); });
  mockGoogle.signOut.mockClear();
  mockAuth.getUserIdentities.mockResolvedValue(has(mail, goog));
  Platform.OS = 'ios';
  await run();
  expect(mockGoogle.signOut).not.toHaveBeenCalled();
});
