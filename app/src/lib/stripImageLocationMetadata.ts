const JPEG_SOI = [0xff, 0xd8] as const;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function join(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((total, part) => total + part.length, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

function matches(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

type ExifOrientation = { value: number; littleEndian: boolean };

function readTiffUint16(bytes: Uint8Array, offset: number, littleEndian: boolean): number | null {
  if (offset < 0 || offset + 2 > bytes.length) return null;
  return littleEndian
    ? bytes[offset] + bytes[offset + 1] * 0x100
    : bytes[offset] * 0x100 + bytes[offset + 1];
}

function readTiffUint32(bytes: Uint8Array, offset: number, littleEndian: boolean): number | null {
  if (offset < 0 || offset + 4 > bytes.length) return null;
  return littleEndian
    ? bytes[offset] + bytes[offset + 1] * 0x100 + bytes[offset + 2] * 0x10000 + bytes[offset + 3] * 0x1000000
    : bytes[offset] * 0x1000000 + bytes[offset + 1] * 0x10000 + bytes[offset + 2] * 0x100 + bytes[offset + 3];
}

function writeTiffUint16(bytes: Uint8Array, offset: number, value: number, littleEndian: boolean): void {
  bytes[offset] = littleEndian ? value & 0xff : (value >>> 8) & 0xff;
  bytes[offset + 1] = littleEndian ? (value >>> 8) & 0xff : value & 0xff;
}

function writeTiffUint32(bytes: Uint8Array, offset: number, value: number, littleEndian: boolean): void {
  if (littleEndian) {
    bytes[offset] = value & 0xff;
    bytes[offset + 1] = (value >>> 8) & 0xff;
    bytes[offset + 2] = (value >>> 16) & 0xff;
    bytes[offset + 3] = (value >>> 24) & 0xff;
  } else {
    bytes[offset] = (value >>> 24) & 0xff;
    bytes[offset + 1] = (value >>> 16) & 0xff;
    bytes[offset + 2] = (value >>> 8) & 0xff;
    bytes[offset + 3] = value & 0xff;
  }
}

function exifOrientation(data: Uint8Array): ExifOrientation | null {
  if (data.length < 14 || !matches(data, [0x45, 0x78, 0x69, 0x66, 0, 0])) return null;
  const tiff = data.subarray(6);
  const littleEndian = tiff[0] === 0x49 && tiff[1] === 0x49;
  if (!littleEndian && !(tiff[0] === 0x4d && tiff[1] === 0x4d)) return null;
  if (readTiffUint16(tiff, 2, littleEndian) !== 42) return null;

  const ifdOffset = readTiffUint32(tiff, 4, littleEndian);
  if (ifdOffset === null || ifdOffset < 8 || ifdOffset > tiff.length - 2) return null;
  const entryCount = readTiffUint16(tiff, ifdOffset, littleEndian);
  if (entryCount === null) return null;
  const entriesStart = ifdOffset + 2;
  const entriesEnd = entriesStart + entryCount * 12;
  if (entriesEnd + 4 > tiff.length) return null;

  for (let index = 0; index < entryCount; index++) {
    const entry = entriesStart + index * 12;
    if (readTiffUint16(tiff, entry, littleEndian) !== 0x0112) continue;
    if (readTiffUint16(tiff, entry + 2, littleEndian) !== 3 || readTiffUint32(tiff, entry + 4, littleEndian) !== 1) return null;
    const value = readTiffUint16(tiff, entry + 8, littleEndian);
    if (value === null || value < 1 || value > 8) return null;
    return { value, littleEndian };
  }
  return null;
}

function minimalExifOrientationSegment(orientation: ExifOrientation): Uint8Array {
  const payload = new Uint8Array(32);
  payload.set([0x45, 0x78, 0x69, 0x66, 0, 0]);
  const tiff = 6;
  payload[tiff] = orientation.littleEndian ? 0x49 : 0x4d;
  payload[tiff + 1] = orientation.littleEndian ? 0x49 : 0x4d;
  writeTiffUint16(payload, tiff + 2, 42, orientation.littleEndian);
  writeTiffUint32(payload, tiff + 4, 8, orientation.littleEndian);
  const ifd = tiff + 8;
  writeTiffUint16(payload, ifd, 1, orientation.littleEndian);
  const entry = ifd + 2;
  writeTiffUint16(payload, entry, 0x0112, orientation.littleEndian);
  writeTiffUint16(payload, entry + 2, 3, orientation.littleEndian);
  writeTiffUint32(payload, entry + 4, 1, orientation.littleEndian);
  writeTiffUint16(payload, entry + 8, orientation.value, orientation.littleEndian);
  writeTiffUint32(payload, entry + 12, 0, orientation.littleEndian);

  const segmentLength = payload.length + 2;
  const segment = new Uint8Array(payload.length + 4);
  segment.set([0xff, 0xe1, (segmentLength >>> 8) & 0xff, segmentLength & 0xff]);
  segment.set(payload, 4);
  return segment;
}

function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;
  let scanStart: number | null = null;
  let orientationWritten = false;
  while (offset < bytes.length) {
    if (scanStart !== null) {
      let markerStart = offset;
      while (offset < bytes.length) {
        if (bytes[offset] !== 0xff) { offset++; continue; }
        markerStart = offset;
        let markerOffset = offset + 1;
        while (markerOffset < bytes.length && bytes[markerOffset] === 0xff) markerOffset++;
        if (markerOffset >= bytes.length) throw new Error('INVALID_IMAGE_DATA');
        const marker = bytes[markerOffset];
        if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) { offset = markerOffset + 1; continue; }
        parts.push(bytes.subarray(scanStart, markerStart));
        scanStart = null;
        offset = markerStart;
        break;
      }
      if (scanStart !== null) { parts.push(bytes.subarray(scanStart)); return join(parts); }
      continue;
    }

    const markerStart = offset;
    if (bytes[offset] !== 0xff) throw new Error('INVALID_IMAGE_DATA');
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) throw new Error('INVALID_IMAGE_DATA');
    const marker = bytes[offset++];

    // Nothing after the end marker: a second picture or a motion clip keeps its own location (R2-C-10).
    if (marker === 0xd9) { parts.push(bytes.subarray(markerStart, offset)); return join(parts); }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      parts.push(bytes.subarray(markerStart, offset));
      continue;
    }

    if (offset + 2 > bytes.length) throw new Error('INVALID_IMAGE_DATA');
    const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
    const segmentEnd = offset + segmentLength;
    if (segmentLength < 2 || segmentEnd > bytes.length) throw new Error('INVALID_IMAGE_DATA');
    const appMarker = marker >= 0xe1 && marker <= 0xef;
    if (!appMarker || marker === 0xe2) parts.push(bytes.subarray(markerStart, segmentEnd));
    else if (marker === 0xe1 && !orientationWritten) {
      const orientation = exifOrientation(bytes.subarray(offset + 2, segmentEnd));
      if (orientation && orientation.value !== 1) {
        parts.push(minimalExifOrientationSegment(orientation));
        orientationWritten = true;
      }
    }
    offset = segmentEnd;
    if (marker === 0xda) scanStart = offset;
  }
  return join(parts);
}

function isPngXmp(type: string, data: Uint8Array): boolean {
  if (type !== 'tEXt' && type !== 'zTXt' && type !== 'iTXt') return false;
  const nul = data.indexOf(0);
  if (nul < 0) return false;
  const keyword = String.fromCharCode(...data.subarray(0, nul)).toLowerCase();
  return keyword === 'xml:com.adobe.xmp';
}

function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [bytes.subarray(0, PNG_SIGNATURE.length)];
  let offset: number = PNG_SIGNATURE.length;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw new Error('INVALID_IMAGE_DATA');
    const length = bytes[offset] * 0x1000000 + bytes[offset + 1] * 0x10000 + bytes[offset + 2] * 0x100 + bytes[offset + 3];
    if (length > bytes.length - offset - 12) throw new Error('INVALID_IMAGE_DATA');
    const end = offset + 12 + length;
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type !== 'eXIf' && !isPngXmp(type, data)) parts.push(bytes.subarray(offset, end));
    offset = end;
    if (type === 'IEND') return join(parts);
  }
  throw new Error('INVALID_IMAGE_DATA');
}

/** Strip GPS-capable EXIF/XMP metadata from supported image containers, failing closed otherwise. */
export function stripImageLocationMetadata(bytes: Uint8Array): Uint8Array {
  if (matches(bytes, JPEG_SOI)) return stripJpegMetadata(bytes);
  if (matches(bytes, PNG_SIGNATURE)) return stripPngMetadata(bytes);
  // HEIC/HEIF, TIFF and other containers need a decoder/container rewrite to remove location data safely.
  throw new Error('UNSUPPORTED_IMAGE_FORMAT');
}
