// Where else the fine print shows: email sign-up, and log-in when Google or Apple can create an account.
import { createElement as h, type ComponentType } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import EmailEntry from '../app/(onboarding)/email';
import LogIn from '../app/(onboarding)/log-in';

let mockMode: string | undefined;
let mockProviders: string[] = [];

jest.mock('react-native', () => {
  const R = jest.requireActual('react');
  const el = (name: string) => ({ children, ...p }: { children?: unknown }) => R.createElement(name, p, children);
  return { Keyboard: { dismiss: () => {} }, ScrollView: el('ScrollView'), Text: el('Text'), TextInput: el('TextInput'), View: el('View') };
});
jest.mock('@tanstack/react-query', () => ({ onlineManager: { setOnline: () => {} } }));
jest.mock('expo-router', () => ({
  useFocusEffect: () => {}, useLocalSearchParams: () => ({ mode: mockMode }), useNavigation: () => ({}), useRouter: () => ({}),
}));
jest.mock('../src/ui', () => ({ Screen: ({ children }: { children?: unknown }) => children }));
jest.mock('../src/components/KeyboardAvoid', () => ({ KeyboardAvoid: ({ children }: { children?: unknown }) => children }));
jest.mock('../src/components/AuthBits', () => ({
  AuthBody: () => null, AuthTitle: () => null, BackButton: () => null, NoteCard: () => null, OrDivider: () => null,
  FinePrint: () => jest.requireActual('react').createElement('FinePrint'),
}));
jest.mock('../src/components/AuthButtons', () => ({
  PrimaryPill: () => null, TextLink: () => null, EmailButton: () => null, ProviderButtons: () => null, currentProviders: () => mockProviders,
}));
jest.mock('../src/components/PasswordField', () => ({ PasswordField: () => null }));
jest.mock('../src/components/CaptchaGate', () => ({ CaptchaGate: () => null }));
jest.mock('../src/components/Mochi', () => ({ Mochi: () => null }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {}, mode: 'light' }) }));
jest.mock('../src/theme/themeHold', () => ({ holdTheme: () => {}, releaseTheme: () => {} }));
jest.mock('../src/theme/tokens', () => ({ fonts: {}, radii: {} }));
jest.mock('../src/lib/captcha', () => ({ captchaOptions: () => ({}) }));
jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
jest.mock('../src/lib/errors', () => ({ friendlyError: () => '' }));
jest.mock('../src/lib/otpFlow', () => ({}));
jest.mock('../src/lib/passwordLogic', () => ({}));
jest.mock('../src/lib/recoveryHold', () => ({ clearPendingPassword: () => {} }));
jest.mock('../src/lib/authCopy', () => ({ EMAIL_HINT: '', isFullEmail: () => false }));
jest.mock('../src/lib/useProviderSignIn', () => ({ useProviderSignIn: () => ({ msg: null, busy: false }) }));
jest.mock('../src/i18n', () => ({ useT: () => (k: string) => k }));

async function count(page: ComponentType) {
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(h(page)); });
  const n = tree.root.findAll((x) => (x.type as unknown) === 'FinePrint').length;
  await act(async () => { tree.unmount(); });
  return n;
}

it('email page: once when signing up, not when logging in', async () => {
  mockMode = undefined;
  expect(await count(EmailEntry)).toBe(1);
  mockMode = 'log-in';
  expect(await count(EmailEntry)).toBe(0);
});

it('log-in page: only when Google or Apple is offered', async () => {
  mockProviders = ['google'];
  expect(await count(LogIn)).toBe(1);
  mockProviders = [];
  expect(await count(LogIn)).toBe(0);
});
