// What a person can actually see. A page holds many things that are not on show: slides
// clipped away beside the one in view, see-through layers, shades drawn over pictures.
// Picking, pins and pictures all ask here, so that they cannot disagree.

import { HOST_TAG, parentOf, viewportRect } from './dom';

const FAINT = 0.05;

const styleOf = (element: Element) => element.ownerDocument.defaultView?.getComputedStyle(element);

function opacityOf(element: Element): number {
  let value = 1;
  for (let el: Element | null = element; el && value >= FAINT; el = parentOf(el)) {
    value *= Number(styleOf(el)?.opacity || 1);
  }
  return value;
}

const isSeen = (element: Element) =>
  styleOf(element)?.visibility === 'visible' && opacityOf(element) >= FAINT;

type Edges = { left: number; top: number; right: number; bottom: number };

/**
 * The part of an element that is on screen: inside the window and inside every box that
 * clips it. Null when none of it is.
 */
export function visibleRect(element: Element): DOMRect | null {
  if (!element.isConnected || !isSeen(element)) return null;
  const rect = viewportRect(element);
  const seen: Edges = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  const clip = (box: Edges, x: boolean, y: boolean) => {
    if (x) {
      seen.left = Math.max(seen.left, box.left);
      seen.right = Math.min(seen.right, box.right);
    }
    if (y) {
      seen.top = Math.max(seen.top, box.top);
      seen.bottom = Math.min(seen.bottom, box.bottom);
    }
  };
  // Absolute and fixed boxes get out of clipping boxes that do not hold them.
  let position = styleOf(element)?.position ?? 'static';
  for (let el = parentOf(element); el; el = parentOf(el)) {
    const style = styleOf(el);
    if (!style) break;
    if (el.localName === 'iframe' || el.localName === 'frame') {
      clip(viewportRect(el), true, true);
      position = style.position;
      continue;
    }
    const moved = style.transform !== 'none' || style.filter !== 'none';
    const holds =
      position === 'fixed'
        ? moved
        : position !== 'absolute' || moved || style.position !== 'static';
    if (!holds) continue;
    // The page's own two outer boxes clip to the window, which is done below.
    if (el.localName !== 'html' && el.localName !== 'body') {
      const x = style.overflowX !== 'visible';
      const y = style.overflowY !== 'visible';
      if (x || y) clip(viewportRect(el), x, y);
    }
    position = style.position;
  }
  clip({ left: 0, top: 0, right: innerWidth, bottom: innerHeight }, true, true);
  const width = seen.right - seen.left;
  const height = seen.bottom - seen.top;
  return width >= 1 && height >= 1 ? new DOMRect(seen.left, seen.top, width, height) : null;
}

const PICTURES = new Set(['img', 'video', 'canvas', 'svg', 'picture']);
const SOLID = new Set([...PICTURES, 'input', 'textarea', 'select', 'button', 'iframe', 'hr']);

/** Nothing of its own to look at: no words, no picture, no colour and no line. */
function isBare(element: Element): boolean {
  if (SOLID.has(element.localName)) return false;
  for (const node of element.childNodes) {
    if (node.nodeType === 3 && node.nodeValue?.trim()) return false;
  }
  const style = styleOf(element);
  if (!style) return false;
  return (
    style.backgroundImage === 'none' &&
    /^(transparent|rgba\(.*,\s*0\))$/.test(style.backgroundColor) &&
    style.boxShadow === 'none' &&
    [style.borderTopWidth, style.borderBottomWidth, style.borderLeftWidth].every(
      (width) => Number.parseFloat(width) === 0,
    )
  );
}

type Root = Document | ShadowRoot;

/** The element a person sees at a point of a document, in that document's coordinates. */
export function seenAt(root: Root, x: number, y: number): Element | null {
  const list = root
    .elementsFromPoint(x, y)
    .filter((el) => el.localName !== HOST_TAG && el.getRootNode() === root && isSeen(el));
  let top = list[0];
  if (!top) return null;
  if (isBare(top)) {
    // An empty layer laid over something else is looked through.
    const under = list.find((el) => !isBare(el));
    if (under && !under.contains(top)) top = under;
  }
  if (!PICTURES.has(top.localName)) {
    // A box that draws a shade over its own picture is hit in the picture's place.
    const holder = top;
    const picture = list.find(
      (el) => el !== holder && PICTURES.has(el.localName) && holder.contains(el),
    );
    if (picture) top = picture;
  }
  if (top.shadowRoot) return seenAt(top.shadowRoot, x, y) ?? top;
  return top;
}

/** True when something else lies over every part of the element that is on screen. */
export function isCovered(element: Element, rect: DOMRect): boolean {
  // Only for elements of this document: a frame's own points are elsewhere.
  if (element.ownerDocument !== document) return false;
  const spots = [
    [0.5, 0.5],
    [0.15, 0.15],
    [0.85, 0.15],
    [0.15, 0.85],
    [0.85, 0.85],
  ] as const;
  return spots.every(([px, py]) => {
    const hit = seenAt(document, rect.x + rect.width * px, rect.y + rect.height * py);
    if (!hit) return false;
    let at: Element | null = hit;
    while (at && at !== element) at = parentOf(at);
    return !at && !hit.contains(element);
  });
}

/** What would change if the element now showed something else. */
export const contentMark = (element: Element): string =>
  `${element.getAttribute('src') ?? ''}|${(element.textContent ?? '').slice(0, 300)}`;
