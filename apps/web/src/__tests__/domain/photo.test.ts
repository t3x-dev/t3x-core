import { expect, it } from 'vitest';
import { memberPhoto } from '@/domain/photo';

it('shows the photo of another person only from a place that cannot watch who looks', () => {
  for (const photo of [
    'data:image/webp;base64,AAAA',
    'https://lh3.googleusercontent.com/a/photo',
    'https://avatars.githubusercontent.com/u/1?v=4',
  ])
    expect(memberPhoto(photo)).toBe(photo);
  for (const photo of [
    null,
    '',
    'https://example.com/track.png',
    'https://evilgoogleusercontent.com/a',
    'https://example.com/githubusercontent.com/',
  ])
    expect(memberPhoto(photo)).toBeNull();
});
