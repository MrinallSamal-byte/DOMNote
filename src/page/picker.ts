// Turns mouse and keys into picks. While picking, the page does not get the clicks.
// Only events made by a person count: a page cannot click for the user.

import type { Modifiers } from '../core/settings';
import { allRoots, deepTarget, frameDocument, HOST_TAG, isElement } from './dom';
import { seenAt, seenThrough } from './visible';

export type PickMode = 'element' | 'text' | 'area' | 'idle';

export type PickerHandlers = {
  mode: () => PickMode;
  frozen: () => boolean;
  hover: (element: Element | null) => void;
  /** One of the clear sheets over frames is on top at this point. */
  sheet: (x: number, y: number) => boolean;
  /** What is outlined on the screen at this moment. */
  shown: () => Element | null;
  pick: (element: Element, add: boolean) => void;
  doublePick: (element: Element) => void;
  text: (range: Range) => void;
  area: (start: { x: number; y: number }, end: { x: number; y: number }, done: boolean) => void;
  /** True when the key was used, so the page should not see it. */
  key: (event: KeyboardEvent, own: boolean) => boolean;
  scrolled: () => void;
  /**
   * Told which keys are down, by every key and mouse event. True when this one has just
   * switched picking on.
   */
  keys: (event: Modifiers | null) => boolean;
  /** True while the keys that switch picking on are held. */
  holding: () => boolean;
  /** The page itself was pressed, by a person. */
  touched: () => void;
  /** Words that were selected as picking came on, or null once they no longer count. */
  selected: (range: Range | null) => void;
};

/** A press that moves further than this draws an area. */
const DRAG = 12;

/** The element a person sees under the mouse, which is not always the one that was hit. */
function seenTarget(event: Event): Element | null {
  const hit = deepTarget(event);
  const { clientX, clientY } = event as MouseEvent;
  // A click made with the keyboard has no place on screen.
  if (!hit || (!clientX && !clientY)) return hit;
  const page = hit.ownerDocument;
  // A clear sheet over an advert is heard here, though the advert can be inside a frame.
  if (page === document) return seenThrough(clientX, clientY) ?? hit;
  const seen = seenAt(page, clientX, clientY) ?? hit;
  // Where a frame shows nothing of its own, the frame is what a person sees.
  const bare = seen === page.body || seen === page.documentElement;
  return (bare && page.defaultView?.frameElement) || seen;
}

const BLOCKED = [
  'pointerdown',
  'pointerup',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
  'touchstart',
  'touchend',
  'submit',
] as const;

const FROZEN = [
  'blur',
  'focusout',
  'mouseout',
  'mouseleave',
  'pointerout',
  'pointerleave',
] as const;

/**
 * On Linux, Alt pressed after Shift can arrive as the Meta key. The place of the key on the
 * keyboard says what was really pressed.
 */
function keysOf(event: MouseEvent | KeyboardEvent): Modifiers {
  const { altKey, shiftKey, ctrlKey, metaKey } = event;
  const code = 'code' in event ? event.code : '';
  if (!/^(Alt|Shift)(Left|Right)$/.test(code) || event.type === 'keypress') {
    return { altKey, shiftKey, ctrlKey, metaKey };
  }
  const down = event.type === 'keydown';
  return code.startsWith('Alt')
    ? { altKey: down, shiftKey, ctrlKey, metaKey: false }
    : { altKey, shiftKey: down, ctrlKey, metaKey };
}

export type Picker = {
  stop: () => void;
  rescan: () => void;
  /** Looks again at what is under a mouse that has not moved: the page may have. */
  look: () => void;
};

export function startPicker(handlers: PickerHandlers): Picker {
  const abort = new AbortController();
  const listening = new WeakMap<Window, (() => void)[]>();
  let drag: { x: number; y: number } | null = null;
  // A press that was taken keeps the rest of its events, even if the keys are let go.
  let taken = false;
  let dragging = false;
  let swallow = false;
  let mouse: { x: number; y: number } | null = null;
  // What was under the mouse as it went down. A slide that moves on before the button is let
  // go does not change what was meant.
  let pressed: Element | null = null;
  let words: Range | null = null;
  // Over DOMNote's own buttons there is nothing to pick.
  let overOwn = false;

  /**
   * On DOMNote's own parts. The clear sheets over frames of other sites do not count: they are
   * only there to hear the mouse, and what is meant is what lies under them.
   */
  const isOwnEvent = (event: Event) => {
    if (!event.composedPath().some((node) => isElement(node) && node.localName === HOST_TAG)) {
      return false;
    }
    const { clientX: x, clientY: y } = event as MouseEvent;
    return !('clientX' in event) || (!x && !y) || !handlers.sheet(x, y);
  };

  const setWords = (range: Range | null) => {
    if (range === words) return;
    words = range;
    handlers.selected(range);
  };

  /** The point lies on the words that were selected. */
  const onWords = (x: number, y: number) =>
    !!words &&
    [...words.getClientRects()].some(
      (r) => x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2,
    );

  function look() {
    if (!mouse || drag || overOwn || handlers.mode() !== 'element') return;
    handlers.hover(seenThrough(mouse.x, mouse.y));
  }

  /** Keys can be read from mouse events too, so the focus may be anywhere. */
  function read(event: Event) {
    if (!event.isTrusted) return;
    const on = handlers.keys(keysOf(event as MouseEvent | KeyboardEvent));
    if (!handlers.holding()) setWords(null);
    if (!on) return;
    rescan();
    // Picking has just come on: show what is under the mouse, and the words already selected.
    look();
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim()) {
      setWords(selection.getRangeAt(0).cloneRange());
    }
  }

  const offset = (view: Window) => {
    let x = 0;
    let y = 0;
    let current: Window = view;
    while (current !== window && current.frameElement) {
      const box = current.frameElement.getBoundingClientRect();
      x += box.x + current.frameElement.clientLeft;
      y += box.y + current.frameElement.clientTop;
      current = current.parent;
    }
    return { x, y };
  };

  const at = (event: MouseEvent, view: Window) => {
    const by = offset(view);
    return { x: event.clientX + by.x, y: event.clientY + by.y };
  };

  /**
   * Can be called again at any time. A frame that loads another page, or is written anew as
   * adverts are, stays the same window but forgets who was listening. Adding the same listener
   * twice does nothing, so each call only puts back what is gone.
   */
  function listen(view: Window) {
    const known = listening.get(view);
    if (known) {
      for (const add of known) add();
      return;
    }
    const all: (() => void)[] = [];
    listening.set(view, all);
    const options = { capture: true, signal: abort.signal, passive: false } as const;
    const hear = <K extends keyof WindowEventMap>(
      type: K,
      listener: (event: WindowEventMap[K]) => void,
    ) => {
      const add = () => view.addEventListener(type, listener, options);
      all.push(add);
      add();
    };

    const block = (event: Event) => {
      // Events made by scripts pass by untouched: the page's own code must keep working,
      // and they can never pick anything.
      if (!event.isTrusted || isOwnEvent(event)) return;
      if (event.type !== 'submit') read(event);
      if (event.type === 'pointerdown') {
        taken = false;
        swallow = false;
        handlers.touched();
      }
      const mode = handlers.mode();
      if (mode === 'idle') {
        if (taken && /pointerup|mouseup|click/.test(event.type)) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
      if (event.type === 'pointerdown') taken = true;
      const mouse = event as MouseEvent;
      // Holding Alt lets the page work, to open a menu for example.
      if (mouse.altKey && !handlers.holding()) {
        // Chrome would download a link clicked with Alt. Follow it instead.
        const link = event.type === 'click' ? deepTarget(event)?.closest('a[href]') : null;
        if (link) {
          event.preventDefault();
          event.stopImmediatePropagation();
          view.setTimeout(() => (link as HTMLElement).click());
        }
        return;
      }
      event.stopImmediatePropagation();
      // In text mode the browser must still be able to select words.
      const selecting = mode === 'text' && /down|up|touch/.test(event.type);
      if (!selecting) event.preventDefault();

      const target = seenTarget(event);
      if (mode === 'area') {
        if (event.type === 'pointerdown' && mouse.button === 0) drag = at(mouse, view);
        if (event.type === 'pointerup' && drag) {
          handlers.area(drag, at(mouse, view), true);
          drag = null;
        }
        return;
      }
      if (mode === 'text') {
        if (event.type === 'pointerup') {
          // The selection is complete after the event.
          view.setTimeout(() => {
            const selection = view.getSelection();
            if (selection && !selection.isCollapsed && selection.toString().trim()) {
              handlers.text(selection.getRangeAt(0).cloneRange());
            }
          });
        }
        return;
      }
      if (event.type === 'pointerdown' && mouse.button === 0) {
        drag = at(mouse, view);
        dragging = false;
        // The page may have shifted since it was last painted. What a person sees outlined is
        // what they press.
        pressed = handlers.shown() ?? target;
      }
      if (event.type === 'pointerup' && drag) {
        const start = drag;
        drag = null;
        if (dragging) {
          dragging = false;
          swallow = true;
          handlers.area(start, at(mouse, view), true);
          return;
        }
      }
      if (!target) return;
      // Shift adds to the note, unless it is one of the keys that switched picking on.
      const add = mouse.shiftKey && !handlers.holding();
      if (event.type === 'click' && mouse.button === 0 && mouse.detail <= 1) {
        const meant = mouse.detail && pressed?.isConnected ? pressed : target;
        pressed = null;
        if (!swallow) {
          if (words && view === window && onWords(mouse.clientX, mouse.clientY)) {
            handlers.text(words);
            setWords(null);
          } else handlers.pick(meant, add);
        }
        swallow = false;
      }
      // On a Mac, a click with Ctrl held arrives as a menu request.
      if (event.type === 'contextmenu' && mouse.ctrlKey && handlers.holding()) {
        handlers.pick(target, false);
      }
      // Disabled controls get no click event, only pointer events.
      if (event.type === 'pointerup' && mouse.button === 0 && target.closest(':disabled')) {
        handlers.pick(target, add);
      }
      if (event.type === 'dblclick') handlers.doublePick(target);
    };
    for (const type of BLOCKED) hear(type, block);

    hear('pointermove', (event) => {
      if (event.isTrusted) {
        mouse = at(event, view);
        overOwn = isOwnEvent(event);
      }
      read(event);
      const mode = handlers.mode();
      if (drag && event.isTrusted && event.buttons === 0) drag = null;
      if (mode === 'element' && drag && event.isTrusted) {
        const now = at(event, view);
        dragging ||= Math.hypot(now.x - drag.x, now.y - drag.y) > DRAG;
        if (dragging) handlers.area(drag, now, false);
        return;
      }
      if (mode === 'area' && drag && event.isTrusted) {
        handlers.area(drag, at(event, view), false);
        return;
      }
      if (mode !== 'element') return;
      if (isOwnEvent(event) || (event.altKey && !handlers.holding())) handlers.hover(null);
      else handlers.hover(seenTarget(event));
    });

    hear('keydown', (event) => {
      if (!event.isTrusted) return;
      read(event);
      const own = isOwnEvent(event);
      const used = handlers.key(event, own);
      if (used) event.preventDefault();
      // Keys typed into DOMNote must not reach the page's own shortcuts. Stopping here
      // does not stop the typing itself.
      if (used || own) event.stopImmediatePropagation();
    });
    for (const type of ['keyup', 'keypress'] as const) {
      hear(type, (event) => {
        const before = handlers.holding();
        read(event);
        // Letting go of Alt alone would otherwise move the focus to the browser's menu.
        if (before && !handlers.holding()) event.preventDefault();
        if (isOwnEvent(event)) event.stopImmediatePropagation();
      });
    }
    // A modal on the page must not pull the focus out of the note box.
    for (const type of ['focusin', 'focusout', 'focus'] as const) {
      hear(type, (event) => {
        const next = (event as FocusEvent).relatedTarget;
        if (isOwnEvent(event) || (isElement(next) && next.localName === HOST_TAG)) {
          event.stopImmediatePropagation();
        }
      });
    }
    for (const type of FROZEN) {
      hear(type, (event) => {
        if (handlers.frozen() && !isOwnEvent(event)) event.stopImmediatePropagation();
      });
    }
    // A key let go while another window had the focus is never heard of.
    hear('blur', (event) => {
      if (event.target === view) handlers.keys(null);
    });
    hear('scroll', () => {
      look();
      handlers.scrolled();
    });
    // The mouse goes into a frame. This is heard here before anything is heard in there.
    hear('pointerover', (event) => {
      const frame = deepTarget(event);
      const inner = frame && frameDocument(frame);
      if (!inner?.defaultView) return;
      listen(inner.defaultView);
      listenToFrames(inner);
    });
    hear('resize', handlers.scrolled);
  }

  function rescan() {
    listen(window);
    listenToFrames(document);
  }

  function listenToFrames(within: Document) {
    for (const frame of within.querySelectorAll('iframe, frame')) {
      const inner = frameDocument(frame);
      if (!inner?.defaultView) continue;
      listen(inner.defaultView);
      listenToFrames(inner);
    }
  }
  // Frames inside shadow roots are looked for once, and again as the mouse goes into them.
  for (const root of allRoots()) {
    const view = 'defaultView' in root ? root.defaultView : null;
    if (view) listen(view);
  }
  rescan();

  return { stop: () => abort.abort(), rescan, look };
}
