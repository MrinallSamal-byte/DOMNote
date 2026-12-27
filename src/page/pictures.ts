// The page's side of taking a picture: hides DOMNote's own parts, holds the page still, and
// says where the noted part is, before and after the capture. The background does the rest.

import { type MeasureReply, MOVED } from '../core/messages';
import type { Note, Rect } from '../core/schema';
import { viewportRect } from './dom';
import { maskRects } from './mask';
import { contentMark, isCovered, visibleRect } from './visible';

/** What a picture still to be taken is of, and what each part of it showed at the pick. */
type Waiting = {
  elements: Element[];
  marks: string[];
  range?: Range | undefined;
  area?: Rect | undefined;
};

/** `pick` is of a note not yet made; the others are of a saved one. */
export type Which = 'pick' | 'before' | 'now';

export type PicturesInput = {
  host: () => HTMLElement | null;
  masks: () => string[];
  note: (id: string) => Note | undefined;
  /** Where a saved note's element is now. */
  found: (id: string) => Element | null;
  frozen: () => boolean;
  /** Values being tried are not the page's own, so they are taken off for the picture. */
  preview: { hide: () => void; back: () => void };
};

export function createPictures(input: PicturesInput) {
  const waiting = new Map<string, Waiting>();
  let revealTimer: number | undefined;
  let stilled: Animation[] = [];
  /** Set by what moves between the two measurements, even when it comes back to its place. */
  let restless = false;
  let watching = 0;

  /**
   * Makes our own parts see-through for a picture. Not `visibility`, which would take the
   * keyboard away from the note box.
   */
  function conceal(on: boolean, longest = 3000) {
    clearTimeout(revealTimer);
    input.host()?.style.setProperty('opacity', on ? '0' : '1', 'important');
    // Never stay unseen if the picture's reply is lost.
    if (on) revealTimer = window.setTimeout(() => conceal(false), longest);
  }

  /** Remembers what was picked. Call what comes back once the picture is taken or given up. */
  function expect(key: string, elements: Element[], range?: Range, area?: Rect): () => void {
    waiting.set(key, { elements, marks: elements.map(contentMark), range, area });
    // Straight away, so that the box does not flash up and vanish again. But when the picture
    // has to wait its turn, the box must not: someone is about to type into it.
    conceal(true, 200);
    return () => {
      waiting.delete(key);
      // Unless a later pick is being pictured right now.
      if (!waiting.size) conceal(false);
    };
  }

  /** Two frames, so the browser has painted without our own parts. */
  const painted = () =>
    new Promise<void>((resolve) => {
      const fallback = setTimeout(resolve, 200);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          clearTimeout(fallback);
          resolve();
        }),
      );
    });

  /** Holds the page's own animations still while it is measured and pictured. */
  function still(on: boolean) {
    if (on) {
      stilled = document.getAnimations().filter((a) => a.playState === 'running');
      for (const animation of stilled) animation.pause();
    } else {
      for (const animation of stilled) if (!input.frozen()) animation.play();
      stilled = [];
    }
  }

  /** What a picture should outline now, or why there is nothing right to outline. */
  function shotRect(key: string, which: Which): Rect | string {
    const window_ = { x: 0, y: 0, width: innerWidth, height: innerHeight };
    let elements: Element[];
    if (which === 'pick') {
      const entry = waiting.get(key);
      if (!entry) return 'It was not on the page any more.';
      if (entry.elements.some((el, i) => !el.isConnected || contentMark(el) !== entry.marks[i])) {
        return 'The page changed what was there before the picture was taken.';
      }
      if (entry.area) {
        const { area } = entry;
        return { ...area, x: area.x - scrollX, y: area.y - scrollY };
      }
      if (entry.range?.startContainer.isConnected) return viewportRect(entry.range);
      elements = entry.elements;
      if (!elements.length) return window_;
    } else {
      const note = input.note(key);
      if (note?.target === 'page' || note?.target === 'site') return window_;
      const element = input.found(key);
      elements = element ? [element] : [];
    }
    const rects = elements.flatMap((el) => {
      const rect = visibleRect(el);
      return rect && !isCovered(el, rect) ? [rect] : [];
    });
    if (!rects.length) return 'It was out of view or hidden when the picture was taken.';
    const x = Math.min(...rects.map((r) => r.left));
    const y = Math.min(...rects.map((r) => r.top));
    return {
      x,
      y,
      width: Math.max(...rects.map((r) => r.right)) - x,
      height: Math.max(...rects.map((r) => r.bottom)) - y,
    };
  }

  /** Looks on and on from the first measurement to the second. Not by frames: a capture holds those up. */
  function watch(on: boolean, key: string, which: Which) {
    clearInterval(watching);
    if (!on) return;
    restless = false;
    const spot = () => {
      const rect = shotRect(key, which);
      return typeof rect === 'string' ? null : rect;
    };
    const first = spot();
    // The second measurement may never come.
    const end = performance.now() + 5000;
    watching = window.setInterval(() => {
      const now = spot();
      const moved = !first || !now || Math.abs(now.x - first.x) + Math.abs(now.y - first.y) > 2;
      if (moved) restless = true;
      if (moved || performance.now() > end) clearInterval(watching);
    }, 15);
  }

  async function measure(key: string, which: Which, after: boolean): Promise<MeasureReply> {
    if (!after) {
      conceal(true);
      still(true);
      input.preview.hide();
      await painted();
    }
    watch(!after, key, which);
    const rect = after && restless ? MOVED : shotRect(key, which);
    // While two fingers have zoomed in, the picture shows only that part of the window.
    const zoom = window.visualViewport;
    const zoomed = zoom && zoom.scale > 1.01 ? zoom : null;
    const shift = (r: Rect) => ({
      x: r.x - (zoomed?.offsetLeft ?? 0),
      y: r.y - (zoomed?.offsetTop ?? 0),
      width: r.width,
      height: r.height,
    });
    const reply: MeasureReply =
      typeof rect === 'string'
        ? { ok: false, error: rect }
        : {
            ok: true,
            viewport: { width: zoomed?.width ?? innerWidth, height: zoomed?.height ?? innerHeight },
            rect: shift(rect),
            hide: maskRects(input.masks()).slice(0, 2000).map(shift),
          };
    if (after || !reply.ok) {
      still(false);
      conceal(false);
      input.preview.back();
    }
    return reply;
  }

  return { expect, measure, painted };
}
