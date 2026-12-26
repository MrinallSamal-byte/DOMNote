// Where the noted part lies in its picture, worked out by hand from the rule in
// docs/BRIEF_FORMAT.md: 80 px around the part, at least 640 by 400 px with the part in the
// middle, moved inwards at the edge of the window.
type Box = { x: number; y: number; width: number; height: number };

export function cutAround(was: Box, viewport: { width: number; height: number }) {
  const width = Math.min(viewport.width, Math.max(640, was.width + 160));
  const height = Math.min(viewport.height, Math.max(400, was.height + 160));
  const middle = { x: was.x + was.width / 2, y: was.y + was.height / 2 };
  const inside = (at: number, most: number) => Math.min(Math.max(at, 0), most);
  return {
    left: inside(middle.x - width / 2, viewport.width - width),
    top: inside(middle.y - height / 2, viewport.height - height),
    width,
    height,
  };
}
