// Turns mouse and keys into picks. While picking, the page does not get the clicks.
// Only events made by a person count: a page cannot click for the user.

import type { Modifiers } from '../core/settings';
import { allRoots, deepTarget, frameDocument, HOST_TAG, isElement } from './dom';
import { seenAt } from './visible';

export type PickMode = 'element' | 'text' | 'area' | 'idle';

export type PickerHandlers = {
  mode: () => PickMode;
  frozen: () => boolean;
  hover: (element: Element | null) => void;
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
};

/** A press that moves further than this draws an area. */
const DRAG = 12;

/** The element a person sees under the mouse, which is not always the one that was hit. */
function seenTarget(event: Event): Element | null {
  const hit = deepTarget(event);
  const { clientX, clientY } = event as MouseEvent;
  // A click made with the keyboard has no place on screen.
  if (!hit || (!clientX && !clientY)) return hit;
  return seenAt(hit.ownerDocument, clientX, clientY) ?? hit;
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

const isOwnEvent = (event: Event) =>
  event.composedPath().some((node) => isElement(node) && node.localName === HOST_TAG);

export function startPicker(handlers: PickerHandlers): { stop: () => void; rescan: () => void } {
  const abort = new AbortController();
  const listening = new WeakSet<Window>();
  let drag: { x: number; y: number } | null = null;
  // A press that was taken keeps the rest of its events, even if the keys are let go.
  let taken = false;
  let dragging = false;
  let swallow = false;
  let mouse: { x: number; y: number } | null = null;

  /** Keys can be read from mouse events too, so the focus may be anywhere. */
  function read(event: Event) {
    if (!event.isTrusted) return;
    if (!handlers.keys(event as MouseEvent)) return;
    // Picking has just come on: show what is under the mouse, and take up selected words.
    if (mouse) handlers.hover(seenAt(document, mouse.x, mouse.y));
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim()) {
      handlers.text(selection.getRangeAt(0).cloneRange());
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

  function listen(view: Window) {
    if (listening.has(view)) return;
    listening.add(view);
    const options = { capture: true, signal: abort.signal, passive: false } as const;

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
        if (!swallow) handlers.pick(target, add);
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
    for (const type of BLOCKED) view.addEventListener(type, block, options);

    view.addEventListener(
      'pointermove',
      (event) => {
        read(event);
        if (event.isTrusted) mouse = at(event, view);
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
        if (isOwnEvent(event) || event.altKey) handlers.hover(null);
        else handlers.hover(seenTarget(event));
      },
      options,
    );

    view.addEventListener(
      'keydown',
      (event) => {
        if (!event.isTrusted) return;
        read(event);
        const own = isOwnEvent(event);
        const used = handlers.key(event, own);
        if (used) event.preventDefault();
        // Keys typed into DOMNote must not reach the page's own shortcuts. Stopping here
        // does not stop the typing itself.
        if (used || own) event.stopImmediatePropagation();
      },
      options,
    );
    for (const type of ['keyup', 'keypress'] as const) {
      view.addEventListener(
        type,
        (event) => {
          const before = handlers.holding();
          read(event);
          // Letting go of Alt alone would otherwise move the focus to the browser's menu.
          if (before && !handlers.holding()) event.preventDefault();
          if (isOwnEvent(event)) event.stopImmediatePropagation();
        },
        options,
      );
    }
    // A modal on the page must not pull the focus out of the note box.
    for (const type of ['focusin', 'focusout', 'focus'] as const) {
      view.addEventListener(
        type,
        (event) => {
          const next = (event as FocusEvent).relatedTarget;
          if (isOwnEvent(event) || (isElement(next) && next.localName === HOST_TAG)) {
            event.stopImmediatePropagation();
          }
        },
        options,
      );
    }
    for (const type of FROZEN) {
      view.addEventListener(
        type,
        (event) => {
          if (handlers.frozen() && !isOwnEvent(event)) event.stopImmediatePropagation();
        },
        options,
      );
    }
    // A key let go while another window had the focus is never heard of.
    view.addEventListener(
      'blur',
      (event) => {
        if (event.target === view) handlers.keys(null);
      },
      options,
    );
    view.addEventListener('scroll', handlers.scrolled, options);
    view.addEventListener('resize', handlers.scrolled, options);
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
  // Frames inside shadow roots are looked for once.
  for (const root of allRoots()) {
    const view = 'defaultView' in root ? root.defaultView : null;
    if (view) listen(view);
  }
  rescan();

  return { stop: () => abort.abort(), rescan };
}
