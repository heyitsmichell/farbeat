import { readFileSync } from 'fs';
import { join } from 'path';
import { ImageManipulator } from 'expo-image-manipulator';
import { fitEdge, PHOTO_MAX_BYTES, readyPhoto } from '../src/lib/photo';

jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: { manipulate: jest.fn() } }));

const ascii = (s: string) => [...s].map((ch) => ch.charCodeAt(0));
const seg = (marker: number, data: number[]) => [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
/** A JPEG with a place written in its details, padded to a size. */
const jpeg = (size = 0) => {
  const head = [0xff, 0xd8, ...seg(0xe1, [...ascii('Exif'), 0, 0, ...ascii('GPS-SECRET')]), ...seg(0xda, [1, 1, 0, 0, 63, 0])];
  const out = new Uint8Array(Math.max(size, head.length + 3)).fill(7);
  out.set(head); out.set([0xff, 0xd9], out.length - 2);
  return out;
};
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const files: Record<string, Uint8Array> = {};
const manipulate = ImageManipulator.manipulate as jest.Mock;
let sizes: unknown[] = [];
const draws = (width: number, height: number, result: Uint8Array) => {
  files['file:///small.jpg'] = result;
  const ref = { width, height, saveAsync: async () => ({ uri: 'file:///small.jpg' }) };
  const context = { resize: (s: unknown) => { sizes.push(s); return context; }, renderAsync: async () => ref };
  manipulate.mockReturnValue(context);
};
beforeEach(() => {
  manipulate.mockReset(); sizes = [];
  global.fetch = jest.fn(async (uri: string) => ({ arrayBuffer: async () => { if (!files[uri]) throw new Error('gone'); return files[uri].slice().buffer; } })) as never;
});
const MB = 1024 * 1024;

it('fits the long side and never makes a photo bigger', () => {
  expect(fitEdge(4000, 3000)).toEqual({ width: 2048 });
  expect(fitEdge(3000, 4000)).toEqual({ height: 2048 });
  expect(fitEdge(2048, 1000)).toBeNull();
});
it('sends a small photo as it is, without its place', async () => {
  files['file:///a.jpg'] = jpeg();
  const r = await readyPhoto('file:///a.jpg');
  expect(manipulate).not.toHaveBeenCalled();
  expect([r.ext, r.contentType]).toEqual(['jpg', 'image/jpeg']);
  expect(text(r.bytes)).not.toContain('GPS-SECRET');
});
it('shrinks a big photo and still removes the place', async () => {
  files['file:///big.jpg'] = jpeg(12 * MB); draws(4000, 3000, jpeg(MB / 2));
  const r = await readyPhoto('file:///big.jpg');
  expect(sizes).toEqual([{ width: 2048 }]);
  expect(r.bytes.length).toBeLessThan(MB);
  expect(text(r.bytes)).not.toContain('GPS-SECRET');
});
it('turns other kinds into a JPEG', async () => {
  files['file:///a.heic'] = Uint8Array.from([0, 0, 0, 24, ...ascii('ftypheic')]); draws(1000, 800, jpeg());
  expect((await readyPhoto('file:///a.heic')).ext).toBe('jpg');
  expect(sizes).toEqual([]);
});
it('sends the original without its place when the phone cannot redraw it, up to 10 MB', async () => {
  manipulate.mockImplementation(() => { throw new Error('no memory'); });
  files['file:///b.jpg'] = jpeg(2 * MB);
  expect(text((await readyPhoto('file:///b.jpg')).bytes)).not.toContain('GPS-SECRET');
  files['file:///c.jpg'] = jpeg(PHOTO_MAX_BYTES + MB);
  await expect(readyPhoto('file:///c.jpg')).rejects.toThrow('PHOTO_TOO_BIG');
  files['file:///d.heic'] = Uint8Array.from(ascii('ftypheic'));
  await expect(readyPhoto('file:///d.heic')).rejects.toThrow('UNSUPPORTED_IMAGE_FORMAT');
});
it('is the only way a picked photo leaves the phone', () => {
  for (const f of ['src/lib/memoriesApi.ts', 'src/lib/storageUpload.ts', 'src/components/dates/live/SaveDate.tsx', 'src/components/games/HuntGame.tsx']) {
    expect(readFileSync(join(__dirname, '..', f), 'utf8')).toMatch(/await readyPhoto\(/);
  }
});
