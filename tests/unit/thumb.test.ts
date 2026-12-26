import { describe, expect, it } from 'vitest';
import { thumbCut } from '../../src/ui/thumb';

const image = { width: 1280, height: 800 };
const box = { width: 72, height: 54 };

describe('the small picture in a list', () => {
  it('has the noted part whole and in the middle', () => {
    const cut = thumbCut(image, { x: 600, y: 300, width: 400, height: 100 }, box);
    expect(cut.x + cut.width / 2).toBeCloseTo(800);
    expect(cut.y + cut.height / 2).toBeCloseTo(350);
    expect(cut.width).toBeGreaterThan(400);
    expect(cut.width / cut.height).toBeCloseTo(4 / 3);
  });

  it('does not come too close to a tiny part', () => {
    expect(thumbCut(image, { x: 600, y: 300, width: 10, height: 10 }, box).width).toBe(260);
  });

  it('stays inside the picture at its corner', () => {
    const cut = thumbCut(image, { x: 1270, y: 0, width: 10, height: 10 }, box);
    expect([cut.x, cut.y]).toEqual([1020, 0]);
  });

  it('shows the middle of a picture made before the part was kept', () => {
    const cut = thumbCut(image, undefined, box);
    expect(cut.height).toBe(800);
    expect(cut.x + cut.width / 2).toBeCloseTo(640);
  });
});
