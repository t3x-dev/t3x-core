import {
  type FileReference,
  looksLikeFileReference,
  parseFileReference,
} from '@t3x-dev/yschema/files';

const LONGEST_SIDE = 2400;

/** A picture that a value holds, or null when the value is anything else. */
export function statePicture(value: unknown): FileReference | null {
  return looksLikeFileReference(value) ? parseFileReference(value) : null;
}

/** Text for places that cannot draw: the name of the file, never its long reference. */
export function pictureText(value: string): string {
  return statePicture(value)?.name ?? value;
}

export { FILE_FORMAT } from '@t3x-dev/yschema/files';

/**
 * Camera photos are drawn again at a size for screens. That also turns them the right way up,
 * which is a note in the file that T3X removes. Charts and screenshots stay exactly as they are.
 */
export async function pictureForState(file: Blob): Promise<Blob> {
  if (file.type !== 'image/jpeg') return file;
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not read this picture.'))),
      'image/jpeg',
      0.9
    )
  );
}
