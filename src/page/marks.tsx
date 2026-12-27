// The lines drawn over the page: what is under the mouse, what a note is about, and the name
// beside it. They only draw. What they stand for is decided in overlay.tsx.

import { nameParts } from '../ui/words';
import { px } from './px';

export type Outline = { x: number; y: number; width: number; height: number; kind: string };

/** `more` is the component that wrote it, where that is known. */
export type Tag = { label: string; more: string; at: Outline };

const TAG_HEIGHT = 24;

/** Above the outline, else under it, else inside. Never off the screen. */
function tagPlace(at: Outline): Record<string, string> {
  const below = at.y + at.height + 6;
  const top =
    at.y > TAG_HEIGHT + 8
      ? at.y - TAG_HEIGHT - 4
      : below + TAG_HEIGHT < innerHeight
        ? below
        : Math.max(6, at.y + 6);
  // Near the right edge it grows to the left, so that it is not cut off.
  if (at.x > innerWidth - 240) {
    return { top: `${top}px`, right: `${Math.max(4, innerWidth - at.x - at.width)}px` };
  }
  return px({ top, left: Math.max(4, at.x) });
}

export function Marks({ outlines, tag }: { outlines: Outline[]; tag: Tag | null }) {
  const name = tag && nameParts(tag.label);
  return (
    <>
      {outlines.map((o, i) => (
        <div
          key={`${i}-${o.kind}`}
          class={`outline ${o.kind}`}
          style={px({ left: o.x, top: o.y, width: o.width, height: o.height })}
        />
      ))}
      {tag && name && (
        <div class="tag" style={tagPlace(tag.at)}>
          <b>{name.name}</b>
          {(tag.more || name.kind) && <span>{tag.more || name.kind}</span>}
        </div>
      )}
    </>
  );
}
