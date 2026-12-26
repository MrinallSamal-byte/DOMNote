// Cuts, covers and outlines a captured picture. Runs in the background worker.

import type { Rect } from '../core/schema';
import type { ShotPlan } from '../core/shot';

export const COVER_COLOUR = '#4b5563';
export const OUTLINE_COLOUR = '#1f55d9';

export async function composeShot(
  picture: Blob,
  planFor: (image: { width: number; height: number }) => ShotPlan | null,
): Promise<{
  bytes: ArrayBuffer;
  type: string;
  width: number;
  height: number;
  mark: Rect;
}> {
  const bitmap = await createImageBitmap(picture);
  try {
    const plan = planFor({ width: bitmap.width, height: bitmap.height });
    if (!plan) throw new Error('The element was not on screen.');
    const canvas = new OffscreenCanvas(plan.to.width, plan.to.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The picture could not be drawn.');
    const { from, to } = plan;
    context.drawImage(bitmap, from.x, from.y, from.width, from.height, 0, 0, to.width, to.height);
    // White on both sides of the colour, so that it shows on a page of any colour.
    const line = Math.max(3, Math.round(to.width / 260));
    const o = plan.outline;
    const stroke = (colour: string, width: number) => {
      context.strokeStyle = colour;
      context.lineWidth = width;
      context.strokeRect(o.x - line / 2, o.y - line / 2, o.width + line, o.height + line);
    };
    stroke('#ffffff', line + 4);
    stroke(OUTLINE_COLOUR, line);
    // Covers go on last, so nothing can draw over them.
    context.fillStyle = COVER_COLOUR;
    for (const cover of plan.covers) context.fillRect(cover.x, cover.y, cover.width, cover.height);
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
    return { bytes: await blob.arrayBuffer(), type: blob.type, ...to, mark: plan.outline };
  } finally {
    bitmap.close();
  }
}
