// Every photo that leaves the phone goes through here: made smaller, and the place it was taken removed from the file.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { stripImageLocationMetadata } from './stripImageLocationMetadata';

export const MAX_PHOTO_EDGE = 2048;
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
/** Photos up to this size are sent as they are (without their location). */
const SMALL = 1024 * 1024;

export type ReadyPhoto = { bytes: Uint8Array; ext: 'jpg' | 'png'; contentType: 'image/jpeg' | 'image/png' };

const known = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50);
const read = async (uri: string) => new Uint8Array(await (await fetch(uri)).arrayBuffer());

/** The new size, or null when it already fits. Never makes a photo bigger. */
export function fitEdge(width: number, height: number, edge = MAX_PHOTO_EDGE): { width: number } | { height: number } | null {
  if (Math.max(width, height) <= edge) return null;
  return width >= height ? { width: edge } : { height: edge };
}

async function shrink(uri: string): Promise<Uint8Array> {
  const full = await ImageManipulator.manipulate(uri).renderAsync();
  const size = fitEdge(full.width, full.height);
  const out = size ? await ImageManipulator.manipulate(full).resize(size).renderAsync() : full;
  return read((await out.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 })).uri);
}

/** Throws UNSUPPORTED_IMAGE_FORMAT, INVALID_IMAGE_DATA or PHOTO_TOO_BIG; anything else means the file could not be read. */
export async function readyPhoto(uri: string): Promise<ReadyPhoto> {
  let bytes: Uint8Array = await read(uri);
  if (!bytes.length) throw new Error('INVALID_IMAGE_DATA');
  if (bytes.length > SMALL || !known(bytes)) { // other kinds, such as HEIC, become JPEG
    // A photo the phone can't redraw is still sent if it is a JPEG or PNG the server takes.
    const small = await shrink(uri).catch(() => null);
    if (small?.length && (small.length < bytes.length || !known(bytes))) bytes = small;
  }
  bytes = stripImageLocationMetadata(bytes);
  if (bytes.length > PHOTO_MAX_BYTES) throw new Error('PHOTO_TOO_BIG');
  return bytes[0] === 0xff ? { bytes, ext: 'jpg', contentType: 'image/jpeg' } : { bytes, ext: 'png', contentType: 'image/png' };
}
