// QA-P2-269: the session stays readable after the first unlock, survives overlapping access, and is not wiped unread.
const mockItems = new Map<string, { v: string; acc?: number }>();
let mockLocked = false;
const mockDeleted = jest.fn();
jest.mock('expo-secure-store', () => {
  const tick = () => new Promise((r) => setImmediate(r));
  const guard = async () => { await tick(); if (mockLocked) throw new Error('interaction not allowed'); };
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
    getItemAsync: async (k: string) => { await guard(); return mockItems.get(k)?.v ?? null; },
    // As the iOS module: an overwrite keeps the old accessibility unless one is passed.
    setItemAsync: async (k: string, v: string, o?: { keychainAccessible?: number }) => { await guard(); mockItems.set(k, { v, acc: o?.keychainAccessible ?? mockItems.get(k)?.acc }); },
    deleteItemAsync: async (k: string) => { await tick(); mockDeleted(k); mockItems.delete(k); },
  };
});
const mockMmkv = new Map<string, unknown>();
jest.mock('../src/lib/mmkv', () => ({ storage: { getAllKeys: () => [...mockMmkv.keys()], contains: (k: string) => mockMmkv.has(k), set: (k: string, v: unknown) => mockMmkv.set(k, v) } }));
const mockClearWidgets = jest.fn();
jest.mock('../modules/couple-widget-actions', () => ({ clearWidgetCredentials: () => mockClearWidgets() }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { Platform } from 'react-native';
import { rawChunked } from '../src/lib/secureChunked';

const long = (c: string) => c.repeat(4000);
const load = () => {
  let m!: typeof import('../src/lib/installCheck');
  jest.isolateModules(() => { m = require('../src/lib/installCheck'); });
  return m;
};
beforeEach(() => { Platform.OS = 'ios'; mockItems.clear(); mockMmkv.clear(); mockLocked = false; jest.clearAllMocks(); });

it.each([['chunked', long('n')], ['short', 'n']])('moves old items over on a %s overwrite', async (_n, next) => {
  // Old items without the setting: a chunked session, a plain value and a crash leftover under the other generation (never
  // read; a short write leaves it, a chunked write overwrites it).
  for (const [k, v] of [['k__g', 'a:1'], ['k__a__0', 'old'], ['k__b__0', 'left'], ['k', 'plain']]) mockItems.set(k, { v });
  expect(await rawChunked.getItem('k')).toBe('old');
  await rawChunked.setItem('k', next);
  expect([...mockItems].filter(([k, i]) => i.acc !== 1 && k !== 'k__b__0').map(([k]) => k)).toEqual([]);
  expect(await rawChunked.getItem('k')).toBe(next);
  await rawChunked.removeItem('k');
  expect(await rawChunked.getItem('k')).toBeNull();
});

it('a read during a write sees a whole value', async () => {
  await rawChunked.setItem('k', long('a'));
  const [, ...reads] = await Promise.all([rawChunked.setItem('k', long('b')), rawChunked.getItem('k'), rawChunked.getItem('k')]);
  expect(reads).toEqual([long('b'), long('b')]);
  const read = rawChunked.getItem('k');
  await Promise.all([read, rawChunked.setItem('k', long('c'))]);
  expect(await read).toBe(long('b'));
});

it('overlapping writes do not mix, and a failed one does not block the next', async () => {
  await rawChunked.setItem('k', long('a'));
  await Promise.all([rawChunked.setItem('k', long('b')), rawChunked.setItem('k', 'c'.repeat(2000))]);
  expect(await rawChunked.getItem('k')).toBe('c'.repeat(2000));
  mockLocked = true;
  await expect(rawChunked.getItem('k')).rejects.toThrow();
  mockLocked = false;
  expect(await rawChunked.getItem('k')).toBe('c'.repeat(2000));
});

it('wipes nothing and sets no marker when the Keychain cannot be read', async () => {
  const m = load();
  mockItems.set(m.AUTH_STORAGE_KEY, { v: 'session' });
  mockLocked = true;
  expect(await m.runInstallCheck()).toBe('ok');
  expect(mockDeleted).not.toHaveBeenCalled();
  expect(mockClearWidgets).not.toHaveBeenCalled();
  expect(mockMmkv.size).toBe(0);
});

it('Android: wipes an unreadable old entry on a fresh install', async () => {
  Platform.OS = 'android'; // read at run time, from the outer module registry
  const m = load();
  mockItems.set(m.AUTH_STORAGE_KEY, { v: 'stale' });
  mockItems.set(`${m.AUTH_STORAGE_KEY}__g`, { v: 'a:1' });
  mockLocked = true;
  expect(await m.runInstallCheck()).toBe('fresh');
  expect(mockItems.size).toBe(0);
  expect(mockMmkv.size).toBe(1);
});

it('still wipes on a fresh install', async () => {
  const m = load();
  mockItems.set(m.AUTH_STORAGE_KEY, { v: 'stale' });
  expect(await m.runInstallCheck()).toBe('fresh');
  expect(mockItems.size).toBe(0);
  expect(mockClearWidgets).toHaveBeenCalled();
  expect(mockMmkv.size).toBe(1);
});
