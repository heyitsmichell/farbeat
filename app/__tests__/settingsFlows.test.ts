const mockRpc = jest.fn();
jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a), auth: { getSession: async () => ({ data: { session: {} } }) } } }));
jest.mock('../src/lib/mmkv', () => ({ prefs: { getBool: jest.fn(), set: jest.fn() } }));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: jest.fn(), useMyCouple: jest.fn() }));

import { unpairAndClear, endedCoupleEnabled, sendReport, fetchEndedCouple, deletionDate } from '../src/lib/unpairApi';
import { signOutBodyKey } from '../src/lib/proLogic';
import { t } from '../src/i18n';

describe('unpairAndClear', () => {
  it('calls unpair_couple and clears cached queries', async () => {
    const client = { removeQueries: jest.fn(), resetQueries: jest.fn().mockResolvedValue(undefined), invalidateQueries: jest.fn().mockResolvedValue(undefined) };
    const rpc = jest.fn().mockResolvedValue({ error: null });
    await unpairAndClear(client, rpc);
    expect(rpc).toHaveBeenCalledWith('unpair_couple');
    expect(client.removeQueries).toHaveBeenCalled();
    expect(client.resetQueries).toHaveBeenCalledWith({ queryKey: ['my-couple'] });
    const pred = client.removeQueries.mock.calls[0][0].predicate;
    expect(pred({ queryKey: ['messages', 'x'] })).toBe(true);
    expect(pred({ queryKey: ['my-profile', 'u'] })).toBe(false);
    expect(pred({ queryKey: ['my-couple', 'u'] })).toBe(false);
  });
  it('does not clear anything when the RPC fails', async () => {
    const client = { removeQueries: jest.fn(), resetQueries: jest.fn(), invalidateQueries: jest.fn() };
    await expect(unpairAndClear(client, jest.fn().mockResolvedValue({ error: new Error('x') }))).rejects.toThrow('x');
    expect(client.removeQueries).not.toHaveBeenCalled();
  });
});

describe('useEndedCouple gating', () => {
  const active = { couple: { status: 'active' } };
  it('is enabled only when signed in, settled and unpaired', () => {
    expect(endedCoupleEnabled(true, true, null)).toBe(true);
    expect(endedCoupleEnabled(true, true, { couple: { status: 'archived' } })).toBe(true);
    expect(endedCoupleEnabled(true, true, active)).toBe(false);
    expect(endedCoupleEnabled(true, false, undefined)).toBe(false);
    expect(endedCoupleEnabled(false, true, null)).toBe(false);
  });
  it('reads the first row of get_my_ended_couple', async () => {
    mockRpc.mockResolvedValueOnce({ data: [{ couple_id: 'c1', partner_name: 'Mika', archived_at: '2026-11-01T00:00:00Z', left_by_me: false }], error: null });
    expect((await fetchEndedCouple())?.partner_name).toBe('Mika');
    mockRpc.mockResolvedValueOnce({ data: [], error: null });
    expect(await fetchEndedCouple()).toBeNull();
  });
  it('adds 30 days', () => expect(deletionDate('2026-11-01T00:00:00Z').toISOString().slice(0, 10)).toBe('2026-12-01'));
});

describe('sendReport', () => {
  const input = { text: ' it broke ', includeLogs: true, platform: 'ios', version: '1.0.0' };
  it('falls back to mailto without a Sentry DSN', () => {
    const sentry = { getClient: () => undefined, withScope: jest.fn(), captureFeedback: jest.fn() };
    const r = sendReport(input, sentry, 'hi@x.test');
    expect(r.via).toBe('mailto');
    expect((r as { url: string }).url).toContain('mailto:hi@x.test');
    expect(decodeURIComponent((r as { url: string }).url)).toContain('it broke');
    expect(sentry.captureFeedback).not.toHaveBeenCalled();
  });
  it('uses Sentry feedback when initialised, and drops breadcrumbs when logs are off', () => {
    const scope = { setTags: jest.fn(), clearBreadcrumbs: jest.fn() };
    const sentry = { getClient: () => ({ getOptions: () => ({ dsn: 'd', enabled: true }) }), withScope: (cb: (s: typeof scope) => void) => cb(scope), captureFeedback: jest.fn() };
    expect(sendReport({ ...input, includeLogs: false }, sentry, 'hi@x.test').via).toBe('sentry');
    expect(sentry.captureFeedback).toHaveBeenCalledWith({ message: 'it broke' });
    expect(scope.clearBreadcrumbs).toHaveBeenCalled();
    expect(scope.setTags).toHaveBeenCalledWith(expect.objectContaining({ platform: 'ios', app_version: '1.0.0' }));
  });
});

describe('sign-out sheet copy (R16-01)', () => {
  it('mentions Pro only when the couple has it', () => {
    expect(t(signOutBodyKey(true), { name: 'Sam' })).toContain('Farbeat Pro keeps running');
    const free = t(signOutBodyKey(false), { name: 'Sam' });
    expect(free).not.toMatch(/Pro/);
    expect(free).toContain('Your space with Sam');
  });
});
