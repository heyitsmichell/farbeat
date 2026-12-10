import { createDebouncedSaver, mergePatch, planHydrate, sanitizePrefs } from '../src/lib/prefsLogic';
import { authStorageKeyFor, decideWelcome, installVerdict, keptLine, secretKeysToWipe, welcomeDue } from '../src/lib/installState';
import { decideRoute, ROUTES, type GateInput } from '../src/gate';

describe('sanitizePrefs', () => {
  it('drops unknown keys and bad values', () => {
    expect(sanitizePrefs({ look: 'dusk', calm: false, evil: 1, bedtime_look: 'yes', digest_seen_at: 'today' })).toEqual({ look: 'dusk', calm: false });
    expect(sanitizePrefs(null)).toEqual({});
    expect(sanitizePrefs([1])).toEqual({});
  });
  it('caps tips at 20 and drops long ones', () => {
    const tips = Array.from({ length: 25 }, (_, i) => `t${i}`).concat(['x'.repeat(41)]);
    expect(sanitizePrefs({ tips_dismissed: tips }).tips_dismissed).toHaveLength(20);
  });
});

describe('planHydrate', () => {
  it('reinstall: empty device takes everything from the server', () => {
    const r = { look: 'midnight', calm: false, bedtime_look: true, digest_seen_at: '2026-11-26' } as const;
    expect(planHydrate({}, r)).toEqual({ applyLocal: r, pushRemote: {} });
  });
  it('first sync: local-only values are pushed up', () => {
    expect(planHydrate({ look: 'dusk' }, {})).toEqual({ applyLocal: {}, pushRemote: { look: 'dusk' } });
  });
  it('conflict: server wins, equal values do nothing', () => {
    expect(planHydrate({ look: 'dusk', calm: true }, { look: 'light', calm: true })).toEqual({ applyLocal: { look: 'light' }, pushRemote: {} });
  });
  it('digest_seen_at: the later day wins in both directions', () => {
    expect(planHydrate({ digest_seen_at: '2026-11-27' }, { digest_seen_at: '2026-11-25' }).pushRemote).toEqual({ digest_seen_at: '2026-11-27' });
    expect(planHydrate({ digest_seen_at: '2026-11-20' }, { digest_seen_at: '2026-11-25' }).applyLocal).toEqual({ digest_seen_at: '2026-11-25' });
  });
  it('tips: union on both sides', () => {
    const p = planHydrate({ tips_dismissed: ['a', 'b'] }, { tips_dismissed: ['b', 'c'] });
    expect(p.applyLocal.tips_dismissed).toEqual(['b', 'c', 'a']);
    expect(p.pushRemote.tips_dismissed).toEqual(['b', 'c', 'a']);
  });
});

describe('debounced saver', () => {
  const fake = () => {
    let fn: (() => void) | null = null;
    return { set: (f: () => void) => { fn = f; return 1; }, clear: () => { fn = null; }, fire: () => { const f = fn; fn = null; f?.(); }, has: () => fn != null };
  };
  it('coalesces patches into one save', async () => {
    const t = fake(); const save = jest.fn().mockResolvedValue(undefined);
    const s = createDebouncedSaver(save, 1500, t);
    s.queue({ look: 'dusk' }); s.queue({ calm: false }); s.queue({ look: 'light' });
    expect(save).not.toHaveBeenCalled();
    t.fire(); await s.flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ look: 'light', calm: false });
  });
  it('flush saves immediately; a failed save is retried with newer values winning', async () => {
    const t = fake(); const save = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const s = createDebouncedSaver(save, 1500, t);
    s.queue({ look: 'dusk', calm: true });
    await s.flush();
    expect(s.pending()).toEqual({ look: 'dusk', calm: true });
    s.queue({ look: 'midnight' });
    await s.flush();
    expect(save).toHaveBeenLastCalledWith({ look: 'midnight', calm: true });
    expect(s.pending()).toEqual({});
  });
  it('mergePatch: later wins', () => expect(mergePatch({ look: 'dusk', calm: true }, { look: 'light' })).toEqual({ look: 'light', calm: true }));
});

describe('install marker', () => {
  it('verdicts', () => {
    expect(installVerdict(true, 0)).toBe('ok');
    expect(installVerdict(false, 0)).toBe('fresh');
    expect(installVerdict(false, 3)).toBe('upgrade');
  });
  it('wipes session siblings and widget keys', () => {
    expect(secretKeysToWipe('sb-abc-auth-token')).toEqual(['sb-abc-auth-token', 'sb-abc-auth-token-user', 'sb-abc-auth-token-code-verifier', 'widget_device_id', 'widget_token_minted_at']);
  });
  it('auth storage key matches the supabase-js default', () => {
    expect(authStorageKeyFor('https://wjxkueowewddytzxntyz.supabase.co')).toBe('sb-wjxkueowewddytzxntyz-auth-token');
    expect(authStorageKeyFor('http://127.0.0.1:54321')).toBe('sb-127-auth-token');
  });
});

describe('welcome back', () => {
  const base = { signedIn: true, signedInOnce: false, coupleSettled: true, coupleActive: true };
  it('shows once for a returning coupled user on a new install', () => expect(decideWelcome(base)).toBe('show'));
  it('waits for the couple query', () => expect(decideWelcome({ ...base, coupleSettled: false })).toBe('wait'));
  it('skips (just marks) when there is no couple', () => expect(decideWelcome({ ...base, coupleActive: false })).toBe('skip'));
  it('never again once this install signed in', () => expect(decideWelcome({ ...base, signedInOnce: true })).toBe('wait'));
  it('nothing while signed out', () => expect(decideWelcome({ ...base, signedIn: false })).toBe('wait'));
  it('kept line leaves out zero counts', () => {
    expect(keptLine({ letters: 3, doodles: 0, voices: 1 })).toBe('3 letters, 1 voice note');
    expect(keptLine({ letters: 0, doodles: 0, voices: 0 })).toBe('');
  });
  it('gate routes to welcome-back once, no loop', () => {
    const g = { loading: false, signedIn: true, profileReady: true, needsProfile: false, coupleReady: true, coupleActive: true, segments: ['(tabs)'], welcomePending: true };
    expect(decideRoute(g)).toBe('/welcome-back');
    expect(decideRoute({ ...g, segments: ['welcome-back'] })).toBeNull();
    expect(decideRoute({ ...g, welcomePending: false })).toBeNull();
  });
});

{ // gate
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
}

import { NOTIFY_CATEGORIES, notifyOn, notifyRows, sanitizeNotify, urgentBreaksQuiet } from '../src/lib/prefsLogic';

describe('notify prefs', () => {
  it('defaults: every category and urgent break-through are on', () => {
    for (const c of NOTIFY_CATEGORIES) expect(notifyOn(undefined, c)).toBe(true);
    expect(urgentBreaksQuiet(undefined)).toBe(true);
    expect(notifyRows('Sam').map((r) => r.key)).toEqual([...NOTIFY_CATEGORIES]);
  });
  it('copy follows the rules: no gendered pronouns, no em dashes', () => {
    const text = notifyRows('they').map((r) => r.label + ' ' + r.hint).join(' ');
    expect(text).not.toMatch(/\b(she|he|her|him|his)\b|—/i);
  });
  it('sanitize keeps known boolean categories only', () => {
    expect(sanitizeNotify({ hearts: false, call: 'no', bogus: false, digest: true })).toEqual({ hearts: false, digest: true });
    expect(sanitizePrefs({ notify: { voice: false, x: 1 }, urgent_breaks_quiet: false })).toEqual({ notify: { voice: false }, urgent_breaks_quiet: false });
    expect(sanitizePrefs({ notify: [true], urgent_breaks_quiet: 'x' })).toEqual({});
  });
  it('mergePatch merges category toggles instead of replacing them', () => {
    expect(mergePatch({ notify: { hearts: false } }, { notify: { call: false, hearts: true } })).toEqual({ notify: { hearts: true, call: false } });
  });
  it('planHydrate: per category, server wins, local-only is pushed', () => {
    const p = planHydrate({ notify: { hearts: false, voice: false } }, { notify: { hearts: true, call: false } });
    expect(p.applyLocal).toEqual({ notify: { hearts: true, call: false } });
    expect(p.pushRemote).toEqual({ notify: { voice: false } });
    expect(planHydrate({}, { notify: { call: false } })).toEqual({ applyLocal: { notify: { call: false } }, pushRemote: {} });
  });
});

describe('welcome back routing in the same render (R15-58)', () => {
  const settled = { signedIn: true, signedInOnce: false, coupleSettled: true, coupleActive: true };
  const gate = { loading: false, signedIn: true, profileReady: true, needsProfile: false, coupleReady: true, coupleActive: true,
    segments: ['(onboarding)', 'code'], seenWelcome: true, pendingInvite: null };
  it('goes straight to Welcome back on the render the couple settles, before the stored flag is set', () => {
    expect(decideRoute({ ...gate, welcomePending: welcomeDue(false, decideWelcome(settled)) })).toBe(ROUTES.welcomeBack);
  });
  it('without it the gate would detour through the tabs first (the old behaviour)', () => {
    expect(decideRoute({ ...gate, welcomePending: false })).toBe(ROUTES.tabs);
  });
  it('stops once Welcome back is done (signed in once)', () => {
    expect(welcomeDue(false, decideWelcome({ ...settled, signedInOnce: true }))).toBe(false);
  });
});
