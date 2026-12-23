const mockRemoveChannel = jest.fn().mockResolvedValue('ok');
const mockChannel = { state: 'joined', on: jest.fn().mockReturnThis(), untrack: jest.fn().mockResolvedValue('ok') };
jest.mock('../src/lib/supabase', () => ({
  supabase: { channel: jest.fn(() => mockChannel), getChannels: jest.fn(() => []), removeChannel: (...a: unknown[]) => mockRemoveChannel(...a) },
}));
import { acquireListenChannel, disposeListenChannel, releaseListenChannel } from '../src/lib/listenApi';

describe('disposeListenChannel (ADR-023)', () => {
  test('does nothing without a room channel', async () => {
    await disposeListenChannel();
    expect(mockRemoveChannel).not.toHaveBeenCalled();
  });
  test('removes the reused channel and forces a fresh one next time', async () => {
    const first = await acquireListenChannel('c1', 'u1');
    expect(first.reused).toBe(false);
    expect((await acquireListenChannel('c1', 'u1')).reused).toBe(true);
    await disposeListenChannel();
    expect(mockRemoveChannel).toHaveBeenCalledWith(mockChannel);
    expect((await acquireListenChannel('c1', 'u1')).reused).toBe(false);
  });
});

describe('snapshot_request handler (P2-128)', () => {
  test('is registered on the channel and cleared on reuse and release', async () => {
    const first = await acquireListenChannel('c2', 'u1');
    expect(mockChannel.on).toHaveBeenCalledWith('broadcast', { event: 'snapshot_request' }, expect.any(Function));
    first.handlers.snapshot_request = jest.fn();
    expect((await acquireListenChannel('c2', 'u1')).handlers.snapshot_request).toBeUndefined();
    first.handlers.snapshot_request = jest.fn();
    releaseListenChannel(first.channel);
    expect(first.handlers.snapshot_request).toBeUndefined();
  });
});
