// Draws a small view of a saved picture with the noted part in the middle of it. A plain
// `object-fit` would show the middle of the picture, which is often not what the note is about.

import type { Rect } from '../core/schema';

/** What to cut from a picture so that `mark` is whole, centred and as large as it can be. */
export function thumbCut(
  image: { width: number; height: number },
  mark: Rect | undefined,
  box: { width: number; height: number },
): Rect {
  const ratio = box.width / box.height;
  const at = mark ?? { x: 0, y: 0, width: image.width, height: image.height };
  // A little of what is around it, and never closer than makes sense for a tiny part.
  let width = Math.max(at.width * 1.16, at.height * 1.16 * ratio, 260);
  let height = width / ratio;
  const shrink = Math.min(1, image.width / width, image.height / height);
  width *= shrink;
  height *= shrink;
  const clamp = (value: number, room: number) => Math.max(0, Math.min(value, room));
  return {
    x: clamp(at.x + at.width / 2 - width / 2, image.width - width),
    y: clamp(at.y + at.height / 2 - height / 2, image.height - height),
    width,
    height,
  };
}

export async function drawThumb(
  canvas: HTMLCanvasElement,
  picture: { bytes: ArrayBuffer | Uint8Array; type: string; mark?: Rect | undefined },
): Promise<void> {
  const bytes = picture.bytes instanceof Uint8Array ? picture.bytes.slice() : picture.bytes;
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: picture.type }));
  const ratio = Math.max(1, Math.min(3, devicePixelRatio || 1));
  canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
  canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
  const from = thumbCut(bitmap, picture.mark, canvas);
  const context = canvas.getContext('2d');
  if (context) context.imageSmoothingQuality = 'high';
  context?.drawImage(
    bitmap,
    from.x,
    from.y,
    from.width,
    from.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  bitmap.close();
}
