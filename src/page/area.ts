// What an area drawn over the page is about.

import type { Rect } from '../core/schema';
import { HOST_TAG, parentOf } from './dom';

const MAX_AREA_PLACES = 8;

/** The largest elements at least 60% inside the area, and their closest shared parent. */
export function elementsIn(area: Rect): { parent: Element | null; inside: Element[] } {
  const chosen: { el: Element; size: number }[] = [];
  const taken = new Set<Element>();
  for (const el of document.body.querySelectorAll('*')) {
    if (el.localName === HOST_TAG || (el.parentElement && taken.has(el.parentElement))) {
      taken.add(el);
      continue;
    }
    const r = el.getBoundingClientRect();
    const size = r.width * r.height;
    if (size < 16) continue;
    const w = Math.min(r.right, area.x + area.width) - Math.max(r.left, area.x);
    const h = Math.min(r.bottom, area.y + area.height) - Math.max(r.top, area.y);
    if (w <= 0 || h <= 0 || (w * h) / size < 0.6) continue;
    chosen.push({ el, size });
    taken.add(el);
  }
  const inside = chosen
    .sort((a, b) => b.size - a.size)
    .slice(0, MAX_AREA_PLACES)
    .map((c) => c.el);
  const middle = document.elementFromPoint(area.x + area.width / 2, area.y + area.height / 2);
  let parent: Element | null = inside[0] ? parentOf(inside[0]) : middle;
  while (parent && !inside.every((el) => parent?.contains(el))) parent = parent.parentElement;
  return { parent: parent ?? document.body, inside };
}
