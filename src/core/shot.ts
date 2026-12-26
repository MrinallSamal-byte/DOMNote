// The geometry of a picture: what to cut out, what to cover, where to draw the outline.

import type { Rect } from './schema';

export const SHOT_PADDING = 80;
/** A small part is shown with enough around it to tell where on the page it is. */
export const SHOT_MIN = { width: 640, height: 400 };
export const SHOT_MAX_WIDTH = 1280;

export type ShotInput = {
  /** CSS pixels of the visible window, scroll bars included. */
  viewport: { width: number; height: number };
  /** Real pixels of the captured picture. */
  image: { width: number; height: number };
  /** The noted element, relative to the window. */
  rect: Rect;
  /** Everything that must not be readable, relative to the window. */
  hide: Rect[];
};

export type ShotPlan = {
  from: Rect;
  to: { width: number; height: number };
  covers: Rect[];
  outline: Rect;
};

function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

/** One side of the cut: the part, its margin, and more for a small part, inside the window. */
function span(at: number, size: number, least: number, room: number) {
  const width = Math.min(Math.max(size + SHOT_PADDING * 2, least), Math.max(room, size));
  const x = at + size / 2 - width / 2;
  // Near an edge the cut moves inwards instead of getting smaller.
  return { x: size > room ? x : Math.max(0, Math.min(x, room - width)), width };
}
const rename = ({ x, width }: { x: number; width: number }) => ({ y: x, height: width });

/** Null when no part of the element is in the window. */
export function planShot({ viewport, image, rect, hide }: ShotInput): ShotPlan | null {
  const window = { x: 0, y: 0, width: viewport.width, height: viewport.height };
  // A zero-sized element still gets a picture of its surroundings.
  const target = { ...rect, width: Math.max(rect.width, 1), height: Math.max(rect.height, 1) };
  if (!intersect(target, window)) return null;
  const padded = intersect(
    {
      ...span(target.x, target.width, SHOT_MIN.width, window.width),
      ...rename(span(target.y, target.height, SHOT_MIN.height, window.height)),
    },
    window,
  );
  if (!padded) return null;

  // Page zoom and dense screens both show up in the picture's real width.
  const scale = image.width / viewport.width;
  const fromX = Math.floor(padded.x * scale);
  const fromY = Math.floor(padded.y * scale);
  const from = {
    x: fromX,
    y: fromY,
    width: Math.max(1, Math.min(image.width, Math.ceil((padded.x + padded.width) * scale)) - fromX),
    height: Math.max(
      1,
      Math.min(image.height, Math.ceil((padded.y + padded.height) * scale)) - fromY,
    ),
  };
  const shrink = Math.min(1, SHOT_MAX_WIDTH / from.width);
  const to = {
    width: Math.max(1, Math.round(from.width * shrink)),
    height: Math.max(1, Math.round(from.height * shrink)),
  };
  const place = (r: Rect) => ({
    x: (r.x * scale - from.x) * shrink,
    y: (r.y * scale - from.y) * shrink,
    width: r.width * scale * shrink,
    height: r.height * scale * shrink,
  });

  const covers: Rect[] = [];
  for (const area of hide) {
    if (area.width <= 0 || area.height <= 0) continue;
    // One CSS pixel more on every side, so no edge of a letter shows.
    const grown = { x: area.x - 1, y: area.y - 1, width: area.width + 2, height: area.height + 2 };
    const inside = intersect(grown, padded);
    if (!inside) continue;
    const at = place(inside);
    const x = Math.floor(at.x);
    const y = Math.floor(at.y);
    covers.push({
      x,
      y,
      width: Math.ceil(at.x + at.width) - x,
      height: Math.ceil(at.y + at.height) - y,
    });
  }
  return { from, to, covers, outline: place(target) };
}

/** The smallest box around both. */
export function around(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** True when the element stayed close enough for one outline to be right for both. */
export const stayed = (a: Rect, b: Rect): boolean =>
  Math.abs(a.x - b.x) <= 8 &&
  Math.abs(a.y - b.y) <= 8 &&
  Math.abs(a.width - b.width) <= 8 &&
  Math.abs(a.height - b.height) <= 8;

/** True when nothing that must be hidden moved while the picture was taken. */
export function sameRects(a: Rect[], b: Rect[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((r, i) => {
    const s = b[i];
    return (
      !!s &&
      Math.abs(r.x - s.x) <= 2 &&
      Math.abs(r.y - s.y) <= 2 &&
      Math.abs(r.width - s.width) <= 2 &&
      Math.abs(r.height - s.height) <= 2
    );
  });
}
