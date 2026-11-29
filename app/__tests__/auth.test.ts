import { availableProviders, needsNewOrPaired, sanitizeCode, decideAuthLanding } from '../src/lib/authProviders';
import { decideRoute, type GateInput } from '../src/gate';

describe('availableProviders', () => {
  it('ios: apple first, then google, only when set', () => {
    expect(availableProviders('ios', { EXPO_PUBLIC_AUTH_APPLE: 'on', EXPO_PUBLIC_AUTH_GOOGLE: 'on' })).toEqual([{ provider: 'apple', mode: 'on' }, { provider: 'google', mode: 'on' }]);
    expect(availableProviders('ios', { EXPO_PUBLIC_AUTH_GOOGLE: 'preview' })).toEqual([]); // 4.8: never Google without Apple
    expect(availableProviders('ios', { EXPO_PUBLIC_AUTH_APPLE: 'on' })).toEqual([{ provider: 'apple', mode: 'on' }]);
    expect(availableProviders('ios', {})).toEqual([]);
    expect(availableProviders('ios', { EXPO_PUBLIC_AUTH_APPLE: '', EXPO_PUBLIC_AUTH_GOOGLE: '' })).toEqual([]);
  });
  it('android never shows apple', () => {
    expect(availableProviders('android', { EXPO_PUBLIC_AUTH_APPLE: 'on', EXPO_PUBLIC_AUTH_GOOGLE: 'on' })).toEqual([{ provider: 'google', mode: 'on' }]);
    expect(availableProviders('android', { EXPO_PUBLIC_AUTH_APPLE: 'on' })).toEqual([]);
  });
  it('dev default: android google preview when env unset, not when explicitly empty or in prod', () => {
    expect(availableProviders('android', {}, true)).toEqual([{ provider: 'google', mode: 'preview' }]);
    expect(availableProviders('android', { EXPO_PUBLIC_AUTH_GOOGLE: '' }, true)).toEqual([]);
    expect(availableProviders('android', {}, false)).toEqual([]);
    expect(availableProviders('ios', {}, true)).toEqual([]);
  });
});

describe('needsNewOrPaired', () => {
  const ok = { email: 'abc@privaterelay.appleid.com', hasCouple: false, profileNew: true };
  it('relay + no couple + new profile', () => expect(needsNewOrPaired(ok)).toBe(true));
  it('otherwise false', () => {
    expect(needsNewOrPaired({ ...ok, email: 'sam@gmail.com' })).toBe(false);
    expect(needsNewOrPaired({ ...ok, email: null })).toBe(false);
    expect(needsNewOrPaired({ ...ok, hasCouple: true })).toBe(false);
    expect(needsNewOrPaired({ ...ok, profileNew: false })).toBe(false);
  });
});

describe('sanitizeCode', () => {
  it('digits only, max 6', () => {
    expect(sanitizeCode('123 456')).toBe('123456');
    expect(sanitizeCode('12a-3')).toBe('123');
    expect(sanitizeCode('1234567890')).toBe('123456');
    expect(sanitizeCode('')).toBe('');
  });
});

describe('welcome routing', () => {
  it('landing', () => {
    expect(decideAuthLanding(false)).toBe('/(onboarding)/welcome');
    expect(decideAuthLanding(true)).toBe('/(onboarding)/log-in');
  });
  const base: GateInput = { loading: false, signedIn: true, profileReady: true, needsProfile: true, coupleReady: true, coupleActive: false, segments: ['(onboarding)', 'log-in'] };
  it('new-or-paired gate', () => {
    expect(decideRoute({ ...base, askNewOrPaired: true })).toBe('/(onboarding)/new-or-paired');
    expect(decideRoute({ ...base, askNewOrPaired: true, segments: ['(onboarding)', 'new-or-paired'] })).toBeNull();
    expect(decideRoute({ ...base, askNewOrPaired: false, segments: ['(onboarding)', 'new-or-paired'] })).toBe('/(onboarding)/about-you');
  });
});
