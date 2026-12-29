import { crc32, deflateSync } from 'node:zlib';

/** What a camera would write beside the pixels. */
export const NOTE = 'GPS 27.4698 S';
const text = (value: string) => Buffer.from(value, 'latin1');

const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([text(type), data]);
  const part = Buffer.alloc(body.length + 8);
  part.writeUInt32BE(data.length);
  body.copy(part, 4);
  part.writeUInt32BE(crc32(body), body.length + 4);
  return part;
};
/** A one pixel PNG that a browser can draw. */
export function png(noted = false, red = 200): Buffer {
  const size = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return Buffer.concat([
    text('\x89PNG\r\n\x1a\n'),
    chunk('IHDR', size),
    ...(noted ? [chunk('eXIf', text(NOTE)), chunk('tEXt', text(`Comment\0${NOTE}`))] : []),
    chunk('IDAT', deflateSync(Buffer.from([0, red, 40, 40]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const segment = (marker: number, data: Buffer) => {
  const part = Buffer.alloc(data.length + 4);
  part.writeUInt16BE(0xff00 + marker);
  part.writeUInt16BE(data.length + 2, 2);
  data.copy(part, 4);
  return part;
};
/** The parts of a JPEG with two scans, escaped bytes and a restart mark. The pixels are made up. */
export function jpeg(noted = false): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, text('JFIF\0\x01\x01')),
    ...(noted ? [segment(0xe1, text(`Exif\0\0${NOTE}`)), segment(0xfe, text(NOTE))] : []),
    segment(0xe2, text('ICC_PROFILE\0\x01\x01color')),
    segment(0xda, Buffer.from([1, 1, 0])),
    Buffer.from([10, 0xff, 0x00, 20, 0xff, 0xd0, 30]),
    segment(0xc4, Buffer.from([5, 6])),
    segment(0xda, Buffer.from([1, 2, 0])),
    Buffer.from([40, 0xff, 0x00, 0xff, 0xd9]),
  ]);
}

const riff = (type: string, data: Buffer) => {
  const head = Buffer.alloc(8);
  head.write(type, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
};
/** The parts of a WebP. The pixels are made up. */
export function webp(noted = false): Buffer {
  const body = Buffer.concat([
    text('WEBP'),
    riff('VP8X', Buffer.from([noted ? 0b1100 : 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
    riff('VP8L', Buffer.from([1, 2, 3])),
    ...(noted ? [riff('EXIF', text(NOTE)), riff('XMP ', text(NOTE))] : []),
  ]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([text('RIFF'), size, body]);
}
