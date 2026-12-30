// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { fileToAttachedImage } from '@/components/generation/attachedImageFile';

describe('clipboard images', () => {
  it('turns a pasted image into a base64 attachment', async () => {
    const png = new File([Uint8Array.from([1, 2, 3])], 'shot.png', { type: 'image/png' });
    const image = await fileToAttachedImage(png);
    expect(image.mediaType).toBe('image/png');
    expect(image.base64).toBe('AQID');
    expect(image.preview).toBe('data:image/png;base64,AQID');
  });
});
