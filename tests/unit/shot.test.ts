import { describe, expect, it } from 'vitest';
import { planShot, sameRects } from '../../src/core/shot';

const viewport = { width: 1000, height: 800 };
const rect = { x: 400, y: 300, width: 100, height: 40 };

describe('the picture plan', () => {
  it.each([1, 2, 1.5, 1.25])('shows a small part in 640 by 400 px at screen ratio %s', (ratio) => {
    const plan = planShot({
      viewport,
      image: { width: 1000 * ratio, height: 800 * ratio },
      rect: { ...rect, x: 402 },
      hide: [],
    });
    // Its middle is 452, 320, so 132..772 by 120..520 in CSS pixels.
    expect(plan?.from).toEqual({
      x: 132 * ratio,
      y: 120 * ratio,
      width: 640 * ratio,
      height: 400 * ratio,
    });
    expect(plan?.to).toEqual({ width: 640 * ratio, height: 400 * ratio });
    expect(plan?.outline).toEqual({
      x: 270 * ratio,
      y: 180 * ratio,
      width: 100 * ratio,
      height: 40 * ratio,
    });
  });

  it('leaves 80 px around a part too big for that', () => {
    const plan = planShot({
      viewport,
      image: { width: 1000, height: 800 },
      rect: { x: 100, y: 200, width: 600, height: 300 },
      hide: [],
    });
    expect(plan?.from).toEqual({ x: 20, y: 120, width: 760, height: 460 });
    expect(plan?.outline).toEqual({ x: 80, y: 80, width: 600, height: 300 });
  });

  it('moves inwards at the edge of the window', () => {
    const plan = planShot({
      viewport,
      image: { width: 1000, height: 800 },
      rect: { x: 950, y: 10, width: 40, height: 20 },
      hide: [],
    });
    expect(plan?.from).toEqual({ x: 360, y: 0, width: 640, height: 400 });
    expect(plan?.outline).toEqual({ x: 590, y: 10, width: 40, height: 20 });
  });

  it('covers a hidden field, one pixel more on each side', () => {
    const plan = planShot({
      viewport,
      image: { width: 2000, height: 1600 },
      rect,
      hide: [{ x: 420, y: 310, width: 50, height: 20 }],
    });
    // 419..471 by 309..331 in CSS pixels, from the corner at 130, 120, twice as large.
    expect(plan?.covers).toEqual([{ x: 578, y: 378, width: 104, height: 44 }]);
  });

  it('leaves out covers outside the crop', () => {
    const plan = planShot({
      viewport,
      image: { width: 1000, height: 800 },
      rect,
      hide: [{ x: 0, y: 0, width: 50, height: 50 }],
    });
    expect(plan?.covers).toEqual([]);
  });

  it('is at most 1280 px wide', () => {
    const plan = planShot({
      viewport,
      image: { width: 3000, height: 2400 },
      rect: { x: 0, y: 0, width: 1000, height: 800 },
      hide: [],
    });
    expect(plan?.from.width).toBe(3000);
    expect(plan?.to).toEqual({ width: 1280, height: 1024 });
    expect(plan?.outline).toEqual({ x: 0, y: 0, width: 1280, height: 1024 });
  });

  it('takes the visible part of an element bigger than the window', () => {
    const plan = planShot({
      viewport,
      image: { width: 1000, height: 800 },
      rect: { x: -100, y: -200, width: 2000, height: 3000 },
      hide: [],
    });
    expect(plan?.from).toEqual({ x: 0, y: 0, width: 1000, height: 800 });
  });

  it('gives nothing for an element off screen', () => {
    expect(
      planShot({
        viewport,
        image: { width: 1000, height: 800 },
        rect: { x: 0, y: 900, width: 10, height: 10 },
        hide: [],
      }),
    ).toBeNull();
  });

  it('notices when something moved during the capture', () => {
    expect(sameRects([rect], [{ ...rect, y: 301 }])).toBe(true);
    expect(sameRects([rect], [{ ...rect, y: 310 }])).toBe(false);
    expect(sameRects([rect], [])).toBe(false);
  });
});
