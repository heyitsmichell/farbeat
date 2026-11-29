const mockSignOut = jest.fn();
const mockGetSession = jest.fn();
jest.mock('../src/lib/supabase', () => ({
  supabase: { auth: { signOut: (...a: unknown[]) => mockSignOut(...a), getSession: (...a: unknown[]) => mockGetSession(...a) } },
}));
jest.mock('../src/lib/delightApi', () => ({ revokeWidgetTokens: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/lib/pushRegistration', () => ({ unregisterPush: jest.fn().mockResolvedValue(undefined) }));
import { signOutEverywhere } from '../src/lib/signOut';

describe('signOutEverywhere', () => {
  beforeEach(() => jest.clearAllMocks());

  it('signs out with local scope', async () => {
    mockSignOut.mockResolvedValue({ error: null });
    await signOutEverywhere();
    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('treats an error as success when no session remains', async () => {
    mockSignOut.mockResolvedValue({ error: new Error('Network request failed') });
    mockGetSession.mockResolvedValue({ data: { session: null } });
    await expect(signOutEverywhere()).resolves.toEqual({ error: null });
  });

  it('returns the error when a session remains', async () => {
    const err = new Error('boom');
    mockSignOut.mockResolvedValue({ error: err });
    mockGetSession.mockResolvedValue({ data: { session: { access_token: 'x' } } });
    await expect(signOutEverywhere()).resolves.toEqual({ error: err });
  });
});
