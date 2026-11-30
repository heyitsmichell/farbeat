const mockRpc = jest.fn();
jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
const mockStore = new Map<string, string>();
jest.mock('../src/lib/mmkv', () => ({
  prefs: {
    getString: (k: string) => mockStore.get(k),
    set: (k: string, v: string) => { mockStore.set(k, String(v)); },
    getBool: () => undefined,
    remove: (k: string) => { mockStore.delete(k); },
  },
}));

import { decideRoute, getPendingInvite, setPendingInvite, ROUTES, PENDING_INVITE_KEY, type GateInput } from '../src/gate';
import { errorCode, friendlyError, inviteOutcome, normalizeInviteCode } from '../src/lib/errors';
import { peekInvite } from '../src/lib/data';

describe('normalizeInviteCode', () => {
  it('uppercases, drops junk and ambiguous letters, caps at 6', () => {
    expect(normalizeInviteCode(' abc-234 ')).toBe('ABC234');
    expect(normalizeInviteCode('ab0o1ilc23456789')).toBe('ABC234');
    expect(normalizeInviteCode('')).toBe('');
  });
});

describe('pending invite storage', () => {
  beforeEach(() => { mockStore.clear(); setPendingInvite(null); });
  it('stores a normalized code and clears it', () => {
    setPendingInvite('abc 234');
    expect(getPendingInvite()).toBe('ABC234');
    expect(mockStore.get(PENDING_INVITE_KEY)).toBe('ABC234');
    setPendingInvite(null);
    expect(getPendingInvite()).toBeNull();
    expect(mockStore.has(PENDING_INVITE_KEY)).toBe(false);
  });
  it('ignores codes that are not 6 valid characters', () => {
    setPendingInvite('abc');
    expect(getPendingInvite()).toBeNull();
  });
});

describe('gate with a pending invite', () => {
  const base: GateInput = { loading: false, signedIn: true, profileReady: true, needsProfile: false, coupleReady: true, coupleActive: false, segments: ['(onboarding)', 'pair'], pendingInvite: 'ABC234' };
  it('sends unpaired people to join, and leaves join alone', () => {
    expect(decideRoute(base)).toBe(ROUTES.join);
    expect(decideRoute({ ...base, segments: ['(onboarding)', 'join'] })).toBeNull();
  });
  it('lets the invite link screen route itself', () => {
    expect(decideRoute({ ...base, segments: ['i', '[code]'] })).toBeNull();
  });
  it('still asks for a profile first, and ignores the invite once paired', () => {
    expect(decideRoute({ ...base, needsProfile: true })).toBe(ROUTES.aboutYou);
    expect(decideRoute({ ...base, coupleActive: true })).toBe(ROUTES.tabs);
  });
  it('without a pending invite behaves as before', () => {
    expect(decideRoute({ ...base, pendingInvite: null })).toBeNull();
  });
});

describe('error to screen mapping', () => {
  it('maps hard failures to the unusable screen', () => {
    for (const c of ['INVITE_NOT_FOUND', 'INVITE_EXPIRED', 'RATE_LIMITED']) expect(inviteOutcome(new Error(c))).toBe('unusable');
  });
  it('maps the rest', () => {
    expect(inviteOutcome(new Error('ALREADY_PAIRED'))).toBe('already');
    expect(inviteOutcome(new Error('SELF_INVITE'))).toBe('self');
    expect(inviteOutcome(new Error('network down'))).toBe('retry');
    expect(errorCode(new Error('INVITE_EXPIRED'))).toBe('INVITE_EXPIRED');
    expect(friendlyError(new Error('INVITE_EXPIRED'))).toMatch(/expired/);
  });
});

describe('peekInvite', () => {
  const future = new Date(Date.now() + 3600_000).toISOString();
  it('returns the inviter name', async () => {
    mockRpc.mockResolvedValueOnce({ data: [{ inviter_name: 'Sam', expires_at: future }], error: null });
    expect(await peekInvite('ABC234')).toEqual({ inviterName: 'Sam', expiresAt: future });
    expect(mockRpc).toHaveBeenCalledWith('peek_invite', { p_code: 'ABC234' });
  });
  it('no rows is INVITE_NOT_FOUND, a past expiry is INVITE_EXPIRED', async () => {
    mockRpc.mockResolvedValueOnce({ data: [], error: null });
    await expect(peekInvite('ABC234')).rejects.toThrow('INVITE_NOT_FOUND');
    mockRpc.mockResolvedValueOnce({ data: [{ inviter_name: 'Sam', expires_at: new Date(Date.now() - 1000).toISOString() }], error: null });
    await expect(peekInvite('ABC234')).rejects.toThrow('INVITE_EXPIRED');
  });
  it('passes server errors through', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: new Error('RATE_LIMITED') });
    await expect(peekInvite('ABC234')).rejects.toThrow('RATE_LIMITED');
  });
});

describe('gate: partner left', () => {
  const base: GateInput = { loading: false, signedIn: true, profileReady: true, needsProfile: false, coupleReady: true, coupleActive: false, segments: ['(onboarding)', 'pair'], pendingInvite: null };
  it('sends an unpaired user whose partner left to the partner-left screen once', () => {
    expect(decideRoute({ ...base, partnerLeft: true })).toBe(ROUTES.partnerLeft);
    expect(decideRoute({ ...base, partnerLeft: true, segments: ['partner-left'] })).toBeNull();
    expect(decideRoute({ ...base, partnerLeft: false })).toBeNull();
  });
  it('an active couple never sees it', () => {
    expect(decideRoute({ ...base, coupleActive: true, partnerLeft: true, segments: ['(tabs)'] })).toBeNull();
  });
});

describe('gate: ended-couple check in flight', () => {
  const base: GateInput = { loading: false, signedIn: true, profileReady: true, needsProfile: false, coupleReady: true, coupleActive: false, segments: ['(tabs)'], pendingInvite: null };
  it('waits instead of sending them to pair (which would create an invite and hide partner-left)', () => {
    expect(decideRoute({ ...base, endedLoading: true })).toBeNull();
    expect(decideRoute({ ...base, endedLoading: false })).toBe(ROUTES.pair);
  });
});
