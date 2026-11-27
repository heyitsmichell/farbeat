import { decideRoute, type GateInput } from '../src/gate';
const base: GateInput = { loading: false, signedIn: true, profileReady: true, needsProfile: false, coupleReady: true, coupleActive: true, segments: ['(tabs)'] };
const t = (o: Partial<GateInput>) => decideRoute({ ...base, ...o });
describe('decideRoute', () => {
  it('waits while loading', () => expect(t({ loading: true })).toBeNull());
  it('signed out -> welcome (or log-in when seen), stays in auth screens', () => {
    expect(t({ signedIn: false })).toBe('/(onboarding)/welcome');
    expect(t({ signedIn: false, seenWelcome: true })).toBe('/(onboarding)/log-in');
    expect(t({ signedIn: false, segments: ['(onboarding)', 'email'] })).toBeNull();
    expect(t({ signedIn: false, segments: ['(onboarding)', 'sign-up'] })).toBeNull();
  });
  it('waits for profile/couple', () => { expect(t({ profileReady: false })).toBeNull(); expect(t({ coupleReady: false })).toBeNull(); });
  it('needs profile -> about-you, no loop', () => {
    expect(t({ needsProfile: true })).toBe('/(onboarding)/about-you');
    expect(t({ needsProfile: true, segments: ['(onboarding)', 'about-you'] })).toBeNull();
  });
  it('unpaired -> pair, no loop', () => {
    expect(t({ coupleActive: false })).toBe('/(onboarding)/pair');
    expect(t({ coupleActive: false, segments: ['(onboarding)', 'pair'] })).toBeNull();
    expect(t({ coupleActive: false, segments: ['(onboarding)', 'about-you'] })).toBe('/(onboarding)/pair');
  });
  it('active couple leaves onboarding, deep links stay', () => {
    expect(t({ segments: ['(onboarding)', 'pair'] })).toBe('/(tabs)');
    expect(t({ segments: ['prompt', 'today'] })).toBeNull();
    expect(t({ segments: ['settings', 'profile'] })).toBeNull();
  });
});
