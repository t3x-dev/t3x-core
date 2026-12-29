const SIDE = 256;

/** Draws a picture as a small square: cut to fill it, or kept whole with clear space around it. */
async function drawSquare(file: Blob, whole: boolean) {
  const picture = await createImageBitmap(file);
  const side = Math[whole ? 'max' : 'min'](picture.width, picture.height);
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  canvas
    .getContext('2d')
    ?.drawImage(
      picture,
      (picture.width - side) / 2,
      (picture.height - side) / 2,
      side,
      side,
      0,
      0,
      SIDE,
      SIDE
    );
  picture.close();
  return canvas;
}

/** A chosen picture as a small square, so a profile never carries a whole camera photo. */
export async function squarePhoto(file: Blob): Promise<string> {
  return (await drawSquare(file, false)).toDataURL('image/webp', 0.86);
}

/** A logo is never cut. */
export async function squareLogo(file: Blob): Promise<Blob> {
  const canvas = await drawSquare(file, true);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not read this picture.'))),
      'image/webp',
      0.9
    )
  );
}
