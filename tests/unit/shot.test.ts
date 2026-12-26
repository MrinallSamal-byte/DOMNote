import { describe, expect, it } from 'vitest';
import { planShot, sameRects } from '../../src/core/shot';

const viewport = { width: 1000, height: 800 };
const rect = { x: 400, y: 300, width: 100, height: 40 };

describe('the picture plan', () => {
  it.each([1, 2, 1.5, 1.25])('crops the element plus 80 px at screen ratio %s', (ratio) => {
    const plan = planShot({
      viewport,
      image: { width: 1000 * ratio, height: 800 * ratio },
      rect,
      hide: [],
    });
    // 320..580 by 220..420 in CSS pixels.
    expect(plan?.from).toEqual({
      x: 320 * ratio,
      y: 220 * ratio,
      width: 260 * ratio,
      height: 200 * ratio,
    });
    expect(plan?.to).toEqual({ width: 260 * ratio, height: 200 * ratio });
    expect(plan?.outline).toEqual({
      x: 80 * ratio,
      y: 80 * ratio,
      width: 100 * ratio,
      height: 40 * ratio,
    });
  });

  it('covers a hidden field, one pixel more on each side', () => {
    const plan = planShot({
      viewport,
      image: { width: 2000, height: 1600 },
      rect,
      hide: [{ x: 420, y: 310, width: 50, height: 20 }],
    });
    expect(plan?.covers).toEqual([{ x: 198, y: 178, width: 104, height: 44 }]);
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
