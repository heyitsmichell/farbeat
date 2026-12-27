/** R2-C-08: account deletion removes unsent videos and their list, and stops a running upload. */
import { forgetVideos, videoOutbox } from '../src/lib/videoSend';

const mockStore: Record<string, string> = {};
const mockDeleted: string[] = [];
let mockSignal: AbortSignal | undefined;
jest.mock('expo-file-system', () => {
  class Entry {
    uri: string;
    exists = true;
    constructor(...parts: unknown[]) { this.uri = parts.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri)).join('/'); }
    delete() { mockDeleted.push(this.uri); }
    createUploadTask(_url: string, o: { signal: AbortSignal }) { mockSignal = o.signal; return {
      uploadAsync: () => new Promise((_, reject) => o.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
    }; }
  }
  return { Directory: Entry, File: Entry, Paths: { document: 'doc' }, UploadType: { BINARY_CONTENT: 0 } };
});
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn(() => () => {}) }));
jest.mock('../src/lib/mmkv', () => ({
  storage: { getString: (k: string) => mockStore[k], set: (k: string, v: string) => { mockStore[k] = v; }, remove: (k: string) => { delete mockStore[k]; }, getBoolean: () => undefined },
}));
jest.mock('../src/lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'me' }, access_token: 't' } } }) }, rpc: jest.fn() },
  supabaseUrl: 'https://x', supabaseAnonKey: 'k',
}));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: jest.fn(), useMyCouple: jest.fn() }));
jest.mock('../src/lib/data', () => ({ newId: () => 'id' }));

it('drops the folder, the list and the upload', async () => {
  const box = videoOutbox('me');
  box.add({ id: 'a', coupleId: 'c', file: 'a.mp4', ms: 1000, note: 'private', canSave: true, replyTo: null, at: '2026-12-27T10:00:00Z' }, 'kept');
  const sent = box.send('a');
  for (let i = 0; i < 10 && !mockSignal; i++) await new Promise((r) => setTimeout(r, 0));
  expect(mockSignal?.aborted).toBe(false);
  forgetVideos('me');
  expect(mockSignal?.aborted).toBe(true);
  expect(mockDeleted).toContain('doc/videos/me');
  await expect(sent).resolves.toBe('gone');
  await new Promise((r) => setTimeout(r, 0)); // let the aborted upload be handled
  expect(mockStore['videos.outbox.me']).toBeUndefined();
  expect(box.getView().drafts).toEqual([]);
  expect(videoOutbox('me').getView().drafts).toEqual([]);
});

it('still deletes the folder and the list when clearing fails', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockStore['videos.outbox.other'] = '[]';
  jest.spyOn(videoOutbox('other'), 'clear').mockImplementation(() => { throw new Error('boom'); });
  expect(() => forgetVideos('other')).not.toThrow();
  expect(mockDeleted).toContain('doc/videos/other');
  expect(mockStore['videos.outbox.other']).toBeUndefined();
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});
