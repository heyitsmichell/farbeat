import { addMemory } from '../src/lib/memoriesApi';

const mockUpload = jest.fn();
const mockRpc = jest.fn(async (..._a: unknown[]) => ({ error: null }));
jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a), storage: { from: () => ({ upload: (...a: unknown[]) => mockUpload(...a), remove: jest.fn() }) } } }));
jest.mock('../src/lib/photo', () => ({ readyPhoto: async () => ({ bytes: new ArrayBuffer(1), ext: 'jpg', contentType: 'image/jpeg' }) }));

const input = { coupleId: 'c1', userId: 'u1', uri: 'file:///a.jpg', caption: '', takenOn: { y: 2026, m: 1, d: 1 } };

beforeEach(() => { mockRpc.mockClear(); });

it('saves when an earlier try already got the photo up', async () => {
  mockUpload.mockResolvedValue({ error: { message: 'The resource already exists' } });
  await expect(addMemory(input, undefined, 'id1')).resolves.toBe('id1');
  expect(mockUpload).toHaveBeenCalledWith('c1/u1/id1.jpg', expect.anything(), { contentType: 'image/jpeg', upsert: false });
  expect(mockRpc).toHaveBeenCalledTimes(1);
});

it('stops on any other upload error', async () => {
  mockUpload.mockResolvedValue({ error: new Error('new row violates row-level security policy') });
  await expect(addMemory(input, undefined, 'id1')).rejects.toThrow('row-level');
  expect(mockRpc).not.toHaveBeenCalled();
});
