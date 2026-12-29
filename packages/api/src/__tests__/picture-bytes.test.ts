import { describe, expect, it } from 'vitest';
import { pictureType, UnreadablePictureError, withoutPictureNotes } from '../lib/picture-bytes';
import { jpeg, NOTE, png, webp } from './fixtures/pictures';

describe('pictures without their notes', () => {
  it.each([
    ['image/png', png],
    ['image/jpeg', jpeg],
    ['image/webp', webp],
  ] as const)('keeps the pixels of a %s and drops what a camera wrote', (type, make) => {
    const noted = make(true);
    expect(pictureType(noted)).toBe(type);
    expect(noted.includes(NOTE)).toBe(true);
    expect(withoutPictureNotes(noted, type)).toEqual(make(false));
    expect(withoutPictureNotes(make(false), type)).toEqual(make(false));
  });

  it('drops what a phone adds after the picture', () => {
    expect(withoutPictureNotes(Buffer.concat([jpeg(true), jpeg(true)]), 'image/jpeg')).toEqual(
      jpeg(false)
    );
  });

  it.each([
    ['image/png', png],
    ['image/jpeg', jpeg],
    ['image/webp', webp],
  ] as const)('refuses a %s that stops early', (type, make) => {
    const whole = make(true);
    for (let end = 16; end < whole.length; end += 1)
      expect(() => withoutPictureNotes(whole.subarray(0, end), type)).toThrow(
        UnreadablePictureError
      );
  });

  it('never accepts a drawing that can hold scripts', () => {
    expect(pictureType(Buffer.from('<svg onload="alert(1)"/>'))).toBeNull();
  });
});
