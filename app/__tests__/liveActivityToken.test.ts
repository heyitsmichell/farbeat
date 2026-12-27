/** R2-A-07: the Live Activity token is saved with this phone's push token. */
import { saveLiveActivityToken } from '../src/lib/liveActivityToken';

const mockRpc = jest.fn();
const mockRegister = jest.fn();
jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('../src/lib/pushRegistration', () => ({ registerPushIfGranted: () => mockRegister() }));

beforeEach(() => { mockRpc.mockReset().mockResolvedValue({ error: null }); mockRegister.mockReset().mockResolvedValue({ ok: true, token: 'ExpoToken' }); });

it('sends the push token when known', async () => {
  await saveLiveActivityToken('ab');
  expect(mockRpc.mock.calls).toEqual([['set_live_activity_token', { p_token: 'ab', p_push_token: 'ExpoToken' }]]);
});

it('calls the old way on a server without 0068', async () => {
  mockRpc.mockResolvedValueOnce({ error: { code: 'PGRST202' } });
  await saveLiveActivityToken('ab');
  expect(mockRpc.mock.calls[1]).toEqual(['set_live_activity_token', { p_token: 'ab' }]);
  expect(mockRpc).toHaveBeenCalledTimes(2);
});

it('does not fall back on any other error', async () => {
  mockRpc.mockResolvedValueOnce({ error: { code: 'P0001' } });
  await saveLiveActivityToken('ab');
  expect(mockRpc).toHaveBeenCalledTimes(1);
});

it('calls the old way when the push token is not known', async () => {
  mockRegister.mockResolvedValue({ ok: false, reason: 'not_granted' });
  await saveLiveActivityToken('ab');
  expect(mockRpc.mock.calls).toEqual([['set_live_activity_token', { p_token: 'ab' }]]);
});
