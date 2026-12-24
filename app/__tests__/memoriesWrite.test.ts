jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));

import {
  buildMemoryPath, canManageMemory, cleanCaption, CAPTION_MAX, dateLabel, isFutureDate, isoToParts, memoryError, memoryInvalidationKeys, invalidateMemories, partsToISO, photoExt,
} from '../src/lib/memoriesApi';

describe('memory paths', () => {
  test('lives in {couple}/{user}/ with the id and a clean extension', () => {
    expect(buildMemoryPath('c1', 'u1', 'id1', 'JPG')).toBe('c1/u1/id1.jpg');
    expect(buildMemoryPath('c1', 'u1', 'id1', '../x')).toBe('c1/u1/id1.x');
    expect(buildMemoryPath('c1', 'u1', 'id1', '')).toBe('c1/u1/id1.jpg');
  });
  test('extension and content type follow the mime, then the uri', () => {
    expect(photoExt('image/png', 'file:///a')).toEqual({ ext: 'png', contentType: 'image/png' });
    expect(photoExt(null, 'file:///a.HEIC')).toEqual({ ext: 'heic', contentType: 'image/heic' });
    expect(photoExt(undefined, 'file:///a')).toEqual({ ext: 'jpg', contentType: 'image/jpeg' });
  });
});

describe('caption', () => {
  test('trims, nulls when empty, caps at 280', () => {
    expect(cleanCaption('  hello  ')).toBe('hello');
    expect(cleanCaption('   ')).toBeNull();
    expect(cleanCaption(null)).toBeNull();
    expect(cleanCaption('x'.repeat(400))).toHaveLength(CAPTION_MAX);
    expect(CAPTION_MAX).toBe(280);
  });
});

describe('dates', () => {
  const now = new Date(2026, 10, 30, 10);
  test('iso round trip and labels', () => {
    expect(partsToISO({ y: 2026, m: 3, d: 9 })).toBe('2026-03-09');
    expect(isoToParts('2026-11-03T10:00:00Z')).toEqual({ y: 2026, m: 11, d: 3 });
    expect(isoToParts(null, now)).toEqual({ y: 2026, m: 11, d: 30 });
    expect(dateLabel('2026-11-30', now)).toMatch(/^Today, /);
    expect(dateLabel('2026-11-03', now)).not.toMatch(/Today/);
  });
  test('future dates are refused', () => {
    expect(isFutureDate({ y: 2026, m: 12, d: 1 }, now)).toBe(true);
    expect(isFutureDate({ y: 2026, m: 11, d: 30 }, now)).toBe(false);
  });
});

describe('author-only actions', () => {
  test('only the author manages a memory', () => {
    expect(canManageMemory({ user_id: 'me' }, 'me')).toBe(true);
    expect(canManageMemory({ user_id: 'them' }, 'me')).toBe(false);
    expect(canManageMemory(null, 'me')).toBe(false);
    expect(canManageMemory({ user_id: 'me' }, undefined)).toBe(false);
  });
  test('server refusals read warmly', () => {
    expect(memoryError({ message: 'MEMORY_NOT_FOUND' })).toMatch(/added by your person/);
    expect(memoryError({ message: 'INVALID_CAPTION' })).toMatch(/280/);
    expect(memoryError({ message: 'CAPTION_REQUIRED' })).toMatch(/few words/);
    expect(memoryError({ message: 'UNSUPPORTED_IMAGE_FORMAT' })).toMatch(/could not be opened/);
  });
});

describe('invalidation after writes', () => {
  test('refreshes the list, the recap and the one memory', () => {
    expect(memoryInvalidationKeys('c1', 'm1')).toEqual([['memories', 'c1'], ['recap', 'c1'], ['memory', 'm1']]);
    expect(memoryInvalidationKeys('c1')).toEqual([['memories', 'c1'], ['recap', 'c1']]);
  });
  test('invalidateMemories calls the client once per key', async () => {
    const calls: unknown[] = [];
    await invalidateMemories({ invalidateQueries: (o) => { calls.push(o.queryKey); return Promise.resolve(); } }, 'c1', 'm1');
    expect(calls).toEqual([['memories', 'c1'], ['recap', 'c1'], ['memory', 'm1']]);
  });
});
