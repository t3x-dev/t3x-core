export type PictureType = 'image/png' | 'image/jpeg' | 'image/webp';

/** The type the bytes really have. An SVG can hold scripts, so it is never accepted. */
export function pictureType(bytes: Buffer): PictureType | null {
  const text = bytes.toString('latin1', 0, 12);
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (text.startsWith('RIFF') && text.endsWith('WEBP')) return 'image/webp';
  return null;
}

export class UnreadablePictureError extends Error {
  constructor() {
    super('This picture is damaged or incomplete. Save it again and retry.');
    this.name = 'UnreadablePictureError';
  }
}

/** What a PNG needs to be drawn. Text, time and camera chunks are left out. */
const PNG_CHUNKS = new Set(
  'IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP sBIT bKGD pHYs acTL fcTL fdAT cICP'.split(' ')
);

function cleanPng(bytes: Buffer): Buffer {
  const parts = [bytes.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (end > bytes.length || (at === 8 && type !== 'IHDR')) break;
    if (PNG_CHUNKS.has(type)) parts.push(bytes.subarray(at, end));
    if (type === 'IEND') return Buffer.concat(parts);
    at = end;
  }
  throw new UnreadablePictureError();
}

function cleanJpeg(bytes: Buffer): Buffer {
  const parts = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    const end = at + 2 + bytes.readUInt16BE(at + 2);
    if (end > bytes.length || end < at + 4) break;
    const label = bytes.toString('latin1', at + 4, at + 16);
    // JFIF, the color profile and Adobe's color note change how it looks. Everything else goes.
    const kept =
      marker < 0xe0 ||
      marker === 0xe0 ||
      (marker === 0xe2 && label.startsWith('ICC_PROFILE')) ||
      (marker === 0xee && label.startsWith('Adobe')) ||
      (marker > 0xef && marker !== 0xfe);
    if (kept) parts.push(bytes.subarray(at, end));
    at = end;
    if (marker !== 0xda) continue;
    // Pixels follow the first scan. A picture can have several scans, with tables between them.
    const close = scanEnd(bytes, at);
    parts.push(bytes.subarray(at, close));
    if (bytes[close] !== 0xff) break;
    if (bytes[close + 1] === 0xd9) {
      parts.push(bytes.subarray(close, close + 2));
      // Phones put a second picture or a video after the end. It is left out.
      return Buffer.concat(parts);
    }
    at = close;
  }
  throw new UnreadablePictureError();
}

function scanEnd(bytes: Buffer, from: number): number {
  for (let at = from; at + 1 < bytes.length; at += 1) {
    const next = bytes[at + 1]!;
    // 00 is an escaped pixel byte, D0 to D7 are restart marks inside the scan.
    if (bytes[at] === 0xff && next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7))
      return at;
  }
  return bytes.length;
}

function cleanWebp(bytes: Buffer): Buffer {
  const parts: Buffer[] = [];
  const size = bytes.readUInt32LE(4) + 8;
  if (size > bytes.length) throw new UnreadablePictureError();
  let at = 12;
  let drawn = false;
  while (at + 8 <= size) {
    const type = bytes.toString('latin1', at, at + 4);
    const length = bytes.readUInt32LE(at + 4);
    const end = at + 8 + length + (length % 2);
    if (end > size) throw new UnreadablePictureError();
    if (['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP'].includes(type)) {
      const part = Buffer.from(bytes.subarray(at, end));
      // The header says which notes follow. Clear the marks for the ones left out.
      if (type === 'VP8X') part[8] = part[8]! & ~0b1100;
      else if (type !== 'ICCP') drawn = true;
      parts.push(part);
    }
    at = end;
  }
  if (!drawn) throw new UnreadablePictureError();
  const body = Buffer.concat(parts);
  const head = Buffer.from(bytes.subarray(0, 12));
  head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}

/**
 * The same pixels without what a camera or an editor wrote beside them, such as the place a photo
 * was taken. A committed picture stays in history, so this happens before it is stored.
 */
export function withoutPictureNotes(bytes: Buffer, type: PictureType): Buffer {
  if (type === 'image/png') return cleanPng(bytes);
  return type === 'image/jpeg' ? cleanJpeg(bytes) : cleanWebp(bytes);
}
