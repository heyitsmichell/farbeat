import { stripImageLocationMetadata } from '../src/lib/stripImageLocationMetadata';

const ascii = (text: string) => Uint8Array.from(Array.from(text, (char) => char.charCodeAt(0)));
const concat = (...parts: Uint8Array[]) => {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
};

function jpegSegment(marker: number, data: Uint8Array): Uint8Array {
  const length = data.length + 2;
  return concat(Uint8Array.from([0xff, marker, length >> 8, length & 0xff]), data);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const length = data.length;
  return concat(
    Uint8Array.from([length >>> 24, length >>> 16, length >>> 8, length]),
    ascii(type),
    data,
    Uint8Array.from([0, 0, 0, 0]),
  );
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

function exifData(littleEndian: boolean, orientation: number | null, gps: boolean): Uint8Array {
  const entryCount = (orientation === null ? 0 : 1) + (gps ? 1 : 0);
  const gpsOffset = 8 + 2 + entryCount * 12 + 4;
  const tiff = new Uint8Array(gpsOffset + (gps ? 3 : 0));
  tiff[0] = littleEndian ? 0x49 : 0x4d;
  tiff[1] = littleEndian ? 0x49 : 0x4d;
  writeTiffUint16(tiff, 2, 42, littleEndian);
  writeTiffUint32(tiff, 4, 8, littleEndian);
  writeTiffUint16(tiff, 8, entryCount, littleEndian);
  let entry = 10;
  if (orientation !== null) {
    writeTiffUint16(tiff, entry, 0x0112, littleEndian);
    writeTiffUint16(tiff, entry + 2, 3, littleEndian);
    writeTiffUint32(tiff, entry + 4, 1, littleEndian);
    writeTiffUint16(tiff, entry + 8, orientation, littleEndian);
    entry += 12;
  }
  if (gps) {
    writeTiffUint16(tiff, entry, 0x8825, littleEndian);
    writeTiffUint16(tiff, entry + 2, 4, littleEndian);
    writeTiffUint32(tiff, entry + 4, 1, littleEndian);
    writeTiffUint32(tiff, entry + 8, gpsOffset, littleEndian);
    tiff.set(ascii('GPS'), gpsOffset);
  }
  writeTiffUint32(tiff, gpsOffset - 4, 0, littleEndian);
  return concat(ascii('Exif\0\0'), tiff);
}

function jpegApp1Payloads(bytes: Uint8Array): Uint8Array[] {
  const payloads: Uint8Array[] = [];
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) break;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9) break;
    if (offset + 2 > bytes.length) break;
    const length = bytes[offset] * 0x100 + bytes[offset + 1];
    const end = offset + length;
    if (length < 2 || end > bytes.length) break;
    if (marker === 0xe1) payloads.push(bytes.subarray(offset + 2, end));
    offset = end;
  }
  return payloads;
}

describe('stripImageLocationMetadata', () => {
  it('removes GPS EXIF, XMP and other JPEG APP metadata but preserves JFIF, ICC and image data', () => {
    const soi = Uint8Array.from([0xff, 0xd8]);
    const app0 = jpegSegment(0xe0, concat(ascii('JFIF\0'), Uint8Array.from([1, 1])));
    const exifGps = jpegSegment(0xe1, concat(ascii('Exif\0\0GPS'), Uint8Array.from([1, 2, 3])));
    const xmp = jpegSegment(0xe1, concat(ascii('http://ns.adobe.com/xap/1.0/\0'), ascii('<x:xmpmeta/>')));
    const gpsApp = jpegSegment(0xe3, concat(ascii('GPS'), Uint8Array.from([4, 5])));
    const app2Icc = jpegSegment(0xe2, concat(ascii('ICC_PROFILE\0'), Uint8Array.from([1, 1])));
    const frame = jpegSegment(0xc0, Uint8Array.from([8, 0, 1, 0, 1, 1, 0x11, 0]));
    const scanHeader = jpegSegment(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0]));
    const firstScan = concat(scanHeader, Uint8Array.from([0x21, 0xff, 0, 0x2a]));
    const metadataBetweenScans = jpegSegment(0xe4, concat(ascii('GPS'), Uint8Array.from([6, 7])));
    const secondScan = concat(scanHeader, Uint8Array.from([0x33, 0xff, 0xd9]));
    const input = concat(soi, app0, exifGps, app2Icc, xmp, gpsApp, frame, firstScan, metadataBetweenScans, secondScan);

    expect(stripImageLocationMetadata(input)).toEqual(concat(soi, app0, app2Icc, frame, firstScan, secondScan));
  });

  it('removes PNG eXIf and XMP chunks while preserving image chunks', () => {
    const signature = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const header = pngChunk('IHDR', Uint8Array.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]));
    const exif = pngChunk('eXIf', concat(ascii('GPS'), Uint8Array.from([1, 2, 3])));
    const xmp = pngChunk('iTXt', concat(ascii('XML:com.adobe.xmp\0\0\0\0\0'), ascii('<x:xmpmeta/>')));
    const image = pngChunk('IDAT', Uint8Array.from([9, 8, 7, 6]));
    const end = pngChunk('IEND', new Uint8Array());

    expect(stripImageLocationMetadata(concat(signature, header, exif, xmp, image, end))).toEqual(concat(signature, header, image, end));
  });

  it('keeps only Orientation=6 from little-endian EXIF and preserves JPEG image data', () => {
    const soi = Uint8Array.from([0xff, 0xd8]);
    const exif = jpegSegment(0xe1, exifData(true, 6, true));
    const frame = jpegSegment(0xc0, Uint8Array.from([8, 0, 1, 0, 1, 1, 0x11, 0]));
    const scanHeader = jpegSegment(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0]));
    const imageData = Uint8Array.from([0x21, 0xff, 0, 0x2a, 0xff, 0xd9]);
    const input = concat(soi, exif, frame, scanHeader, imageData);
    const output = stripImageLocationMetadata(input);

    expect(jpegApp1Payloads(output)).toEqual([exifData(true, 6, false)]);
    expect(String.fromCharCode(...output)).not.toContain('GPS');
    expect(output.slice(output.length - scanHeader.length - imageData.length)).toEqual(concat(scanHeader, imageData));
  });

  it('preserves Orientation=6 from big-endian EXIF', () => {
    const soi = Uint8Array.from([0xff, 0xd8]);
    const exif = jpegSegment(0xe1, exifData(false, 6, true));
    const frame = jpegSegment(0xc0, Uint8Array.from([8, 0, 1, 0, 1, 1, 0x11, 0]));
    const scanHeader = jpegSegment(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0]));
    const input = concat(soi, exif, frame, scanHeader, Uint8Array.from([0x21, 0xff, 0, 0x2a, 0xff, 0xd9]));

    expect(jpegApp1Payloads(stripImageLocationMetadata(input))).toEqual([exifData(false, 6, false)]);
  });

  it('drops EXIF APP1 when it has no orientation tag', () => {
    const soi = Uint8Array.from([0xff, 0xd8]);
    const exif = jpegSegment(0xe1, exifData(true, null, true));
    const frame = jpegSegment(0xc0, Uint8Array.from([8, 0, 1, 0, 1, 1, 0x11, 0]));
    const scanHeader = jpegSegment(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0]));
    const input = concat(soi, exif, frame, scanHeader, Uint8Array.from([0x21, 0xff, 0, 0x2a, 0xff, 0xd9]));

    expect(jpegApp1Payloads(stripImageLocationMetadata(input))).toEqual([]);
  });

  it('copies nothing after the JPEG end marker (R2-C-10)', () => {
    const scan = concat(jpegSegment(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0])), Uint8Array.from([0x21, 0xff, 0xd9]));
    const picture = concat(Uint8Array.from([0xff, 0xd8]), scan);
    const tail = concat(Uint8Array.from([0xff, 0xd8]), jpegSegment(0xe1, exifData(true, null, true)), ascii('CLIP'));
    expect(stripImageLocationMetadata(concat(picture, tail))).toEqual(picture);
  });

  it('copies nothing after the PNG IEND chunk (R2-C-10)', () => {
    const png = concat(
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', new Uint8Array(13)), pngChunk('IEND', new Uint8Array()),
    );
    expect(stripImageLocationMetadata(concat(png, ascii('GPS 51.5,-0.1')))).toEqual(png);
  });

  it('rejects unsupported containers rather than uploading unstripped bytes', () => {
    expect(() => stripImageLocationMetadata(ascii('ftypheic'))).toThrow('UNSUPPORTED_IMAGE_FORMAT');
  });

  it('rejects malformed PNG chunk lengths', () => {
    const signature = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const invalidLength = Uint8Array.from([0, 0xff, 0xff, 0xff]);
    expect(() => stripImageLocationMetadata(concat(signature, invalidLength, ascii('IDAT'), new Uint8Array(4)))).toThrow('INVALID_IMAGE_DATA');
  });
});
