// The part of DOMNote that runs on the page: picking, the note box and the pins. It never
// touches the database. It sends what it found to the background.

import { signal } from '@preact/signals';
import { render } from 'preact';
import { cleanText, cleanUrl, hidePaths } from '../core/clean';
import { guideStep, isGuiding } from '../core/guide';
import {
  draftReplySchema,
  helloReplySchema,
  type OkReply,
  type OverlayMessage,
  okReplySchema,
  overlayMessageSchema,
  type Typing,
} from '../core/messages';
import { isDevAddress, originOf, routeKey } from '../core/project';
import type { Note, NoteDraft, Place, Rect, Source, StyleProperty } from '../core/schema';
import { LIMITS, styleChangeSchema } from '../core/schema';
import {
  holdLabel,
  isHolding,
  type Modifiers,
  readSettings,
  type Settings,
} from '../core/settings';
import { componentOf } from '../core/source-frames';
import { closeMenu, menuKey } from '../ui/menu';
import { KIND_WORDS_SHORT } from '../ui/words';
import { elementsIn } from './area';
import { type Attacher, createAttacher, type Found, pinPlace } from './attach';
import { Dock } from './dock';
import {
  allRoots,
  frameDocument,
  HOST_TAG,
  parentOf,
  queryDeep,
  type Root,
  shadowOf,
  viewportRect,
} from './dom';
import { classWord, fingerprint, isDrawing, labelOf, similarTo, visibleText } from './fingerprint';
import { Guide } from './guide';
import { Marks, type Outline, type Tag } from './marks';
import { isMasked, maskSelector } from './mask';
import { type Crumb, type Draft, NoteBox, type Shot } from './notebox';
import { type Picker, type PickMode, startPicker } from './picker';
import { createPictures } from './pictures';
import { type Pin, Pins } from './pins';
import { createPreview, currentValues, onlyText } from './preview';
import { px } from './px';
import { askProbe, readErrors, resolveSource, watchErrors } from './source-lookup';
import { CSS_TEXT } from './styles';
import { editableText, editorStyle } from './text-edit';
import { isCovered, visibleRect } from './visible';

type BoxState = {
  id: string;
  /** What was read when the element was picked. It is not read again when saving. */
  picked: Picked;
  target: 'element' | 'elements' | 'text' | 'area' | 'page';
  /** In the same order as `places`. */
  elements: Element[];
  places: Place[];
  /** Elements stepped up from, so that arrow down can go back. */
  chain: Element[];
  range?: Range;
  area?: Rect;
  draft: Draft;
  message?: string;
  saving: boolean;
  armed: boolean;
  blurs: number;
  /** Clicks add elements to this note until it is switched off. */
  adding: boolean;
  /** The controls for trying values on the page are open. */
  trying: boolean;
  shot: Shot;
  /** The page is shown as it was, to compare. */
  before: boolean;
  /** What could be tried, as it was at the pick. */
  current?: Record<StyleProperty, string> | undefined;
  words?: string | undefined;
};

type Picked = {
  page: NoteDraft['page'];
  screen: { width: number; height: number; dpr: number };
  /** Names the picture taken at this moment. */
  shot: string;
  /** What the page's own code said about each element, on development sites. */
  answers: ReturnType<typeof askProbe>[];
};

type Editor = { element: Element; from: string; value: string; style: Record<string, string> };

type View = {
  mode: PickMode;
  box: BoxState | null;
  editor: Editor | null;
  outlines: Outline[];
  tag: Tag | null;
  pins: Pin[];
  openPin: number | null;
  toast: { text: string; act?: { name: string; run: () => void } } | null;
  flash: Outline | null;
  /** Over frames of other sites, so that they can be picked at all. */
  covers: { element: Element; x: number; y: number; width: number; height: number }[];
  repin: string | null;
  frozen: boolean;
  stale: boolean;
  /** The keys that switch picking on are down. */
  held: boolean;
};

const START: View = {
  mode: 'idle',
  box: null,
  editor: null,
  outlines: [],
  tag: null,
  pins: [],
  openPin: null,
  toast: null,
  flash: null,
  covers: [],
  repin: null,
  frozen: false,
  stale: false,
  held: false,
};

const MAC = /Mac/.test(navigator.platform);

const fromBase64 = (data: string): Uint8Array =>
  Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

export function createOverlay() {
  // Not randomUUID: that is missing on plain http sites other than localhost.
  const random = crypto.getRandomValues(new Uint32Array(3));
  const channel = `domnote-${[...random].map((n) => n.toString(36)).join('-')}`;
  const view = signal<View>(START);
  const set = (patch: Partial<View>) => {
    view.value = { ...view.value, ...patch };
  };

  let host: HTMLElement | null = null;
  let shadow: ShadowRoot | null = null;
  let layer: HTMLElement | null = null;
  let picker: Picker | null = null;
  let observer: MutationObserver | null = null;
  let timers: number[] = [];

  let settings: Settings = readSettings({});
  let lastPress = Number.NEGATIVE_INFINITY;
  const preview = createPreview();
  let notes: Note[] = [];
  let learned = false;
  let extraMasks: string[] = [];
  let devOrigins: string[] = [];
  let shots = 0;
  const found = new Map<string, Found>();
  let boxes = 0;
  let hover: Element | null = null;
  let hoverChain: Element[] = [];
  /** The highlight was moved with the arrow keys, so it wins over the mouse. */
  let steered = false;
  /** Words selected before picking came on. A click on them notes them. */
  let words: Range | null = null;
  /** One of the boxes around the picked part, while the mouse is on its name. */
  let hint: Element | null = null;
  let lastRoute = routeKey(location.href);
  let attachRun = 0;
  let attachTimer: number | undefined;
  let lastAttach = 0;
  /** How long the last look for the notes kept the page busy, in milliseconds. */
  let attachCost = 0;
  let typingTimer: number | undefined;
  let toastTimer: number | undefined;
  let frame = 0;

  const send = (message: unknown): Promise<unknown> =>
    chrome.runtime.sendMessage(message).catch((error: unknown) => {
      if (!chrome.runtime?.id) retire();
      throw error;
    });
  const quietly = (message: unknown) => void send(message).catch(() => undefined);

  const isDev = () => isDevAddress(location.href, devOrigins);
  const mask = () => maskSelector(extraMasks);

  function toast(text: string, act?: { name: string; run: () => void }) {
    set({ toast: { text, ...(act ? { act } : {}) } });
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toast: null }), act ? 7000 : 4000);
  }

  const pictures = createPictures({
    host: () => host,
    masks: () => extraMasks,
    note: (id) => notes.find((n) => n.id === id),
    found: (id) => found.get(id)?.element ?? null,
    frozen: () => view.value.frozen,
    preview: {
      hide: () => preview.compare(true),
      back: () => preview.compare(view.value.box?.before ?? false),
    },
  });

  /** A frame that finishes loading can turn out to be of another site, or shows a new page. */
  function frameLoaded() {
    framesOld = true;
    picker?.rescan();
    scheduleRedraw();
  }

  // ---- The layer ----

  /** Above everything, and inside a modal dialog when one is open: the rest is inert then. */
  function placeHost() {
    if (!host) return;
    const modal = [...document.querySelectorAll('dialog')].filter((d) => d.matches(':modal')).pop();
    const parent = modal ?? document.documentElement;
    if (host.parentNode === parent && host.matches(':popover-open')) return;
    const focused = shadow?.activeElement as HTMLElement | null;
    parent.append(host);
    try {
      if (host.matches(':popover-open')) host.hidePopover();
      host.showPopover();
    } catch {
      // Without the top layer the high z-index still applies.
    }
    focused?.focus({ preventScroll: true });
  }

  function raise() {
    if (!host?.matches(':popover-open')) return;
    const focused = shadow?.activeElement as HTMLElement | null;
    host.hidePopover();
    host.showPopover();
    focused?.focus({ preventScroll: true });
  }

  function mount() {
    if (host) return;
    host = document.createElement(HOST_TAG);
    host.setAttribute('popover', 'manual');
    host.style.cssText =
      'all: initial !important; display: block !important; position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: transparent !important; overflow: visible !important; pointer-events: none !important; z-index: 2147483647 !important;';
    // Closed, so the page cannot reach in. Tests need to reach in.
    shadow = host.attachShadow({ mode: __DOMNOTE_TEST__ ? 'open' : 'closed' });
    const style = document.createElement('style');
    style.textContent = CSS_TEXT;
    layer = document.createElement('div');
    layer.className = 'layer';
    shadow.append(style, layer);
    // Clicks inside DOMNote must not reach the page's "clicked outside" handlers.
    for (const type of [
      'pointerdown',
      'pointerup',
      'mousedown',
      'mouseup',
      'click',
      'dblclick',
      'contextmenu',
      'wheel',
      'input',
      'touchstart',
      'touchend',
    ]) {
      shadow.addEventListener(type, (event) => event.stopPropagation(), { passive: true });
    }
    placeHost();
    render(<App />, layer);

    picker = startPicker({
      mode: () => picking(),
      keys: onKeys,
      holding: () => view.value.held,
      touched: () => {
        closeMenu();
        if (picking() === 'idle') lastPress = performance.now();
      },
      frozen: () => view.value.frozen,
      hover: onHover,
      sheet: (x, y) => !!shadow?.elementFromPoint(x, y)?.classList.contains('cover'),
      shown: () => (hover?.isConnected && !steered ? hover : null),
      pick: onPick,
      doublePick: onDoublePick,
      text: onText,
      area: onArea,
      key: onKey,
      scrolled: scheduleRedraw,
      selected: (range) => {
        words = range;
        scheduleRedraw();
      },
    });

    observer = new MutationObserver((records) => {
      if (
        records.every(
          (r) =>
            r.target === host ||
            (r.target.contains(host) && r.addedNodes.length === 1 && r.addedNodes[0] === host),
        )
      )
        return;
      scheduleRedraw();
      // Scripts that move things write a style on every frame. That changes where an element
      // is, not which one it is, so the costly steps are left out.
      if (records.every((r) => r.type === 'attributes' && r.attributeName === 'style')) return;
      framesOld = true;
      placeHost();
      if (records.some((r) => r.type === 'attributes' && r.attributeName === 'open')) raise();
      picker?.rescan();
      checkRoute();
      scheduleAttach();
    });
    // A frame that finishes loading changes nothing in the document, yet may need a cover.
    document.addEventListener('load', frameLoaded, true);
    document.addEventListener('readystatechange', scheduleAttach);
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    window.addEventListener('popstate', checkRoute);
    window.addEventListener('hashchange', checkRoute);
    navigation()?.addEventListener('navigatesuccess', checkRoute);
    window.addEventListener('pagehide', flushTyping);
    timers = [
      window.setInterval(() => {
        checkRoute();
        if (!chrome.runtime?.id) retire();
      }, 1000),
      // Things move without any change to the page's elements: slides, sticky bars.
      window.setInterval(follow, 200),
    ];
  }

  /** The extension was updated or removed under this page: leave only the notice. */
  function retire() {
    preview.clear();
    picker?.stop();
    observer?.disconnect();
    for (const timer of timers) clearInterval(timer);
    clearTimeout(attachTimer);
    set({ stale: true, mode: 'idle', box: null, editor: null, pins: [] });
  }

  const navigation = () => (window as unknown as { navigation?: EventTarget }).navigation;

  function unmount(tell: boolean) {
    picker?.stop();
    observer?.disconnect();
    document.removeEventListener('load', frameLoaded, true);
    document.removeEventListener('readystatechange', scheduleAttach);
    for (const timer of timers) clearInterval(timer);
    clearTimeout(attachTimer);
    window.removeEventListener('popstate', checkRoute);
    window.removeEventListener('hashchange', checkRoute);
    navigation()?.removeEventListener('navigatesuccess', checkRoute);
    window.removeEventListener('pagehide', flushTyping);
    if (view.value.frozen) freeze(false);
    preview.clear();
    if (layer) render(null, layer);
    host?.remove();
    host = shadow = layer = picker = observer = null;
    view.value = START;
    attachRun++;
    if (tell) quietly({ type: 'overlay/closed' });
  }

  // ---- Notes on this page ----

  async function hello(restore: boolean) {
    const reply = helloReplySchema.parse(
      await send({
        type: 'overlay/hello',
        url: location.href.slice(0, 4000),
        title: document.title.slice(0, 500),
      }),
    );
    const kept = settings.keepPicking;
    settings = readSettings(reply);
    if (kept !== settings.keepPicking) setMode(settings.keepPicking ? 'element' : 'idle');
    notes = reply.notes;
    learned = reply.learned;
    extraMasks = reply.extraMasks;
    devOrigins = reply.devOrigins;
    if (isDev()) watchErrors(channel);
    for (const id of [...found.keys()]) if (!notes.some((n) => n.id === id)) found.delete(id);
    await runAttach();
    if (restore && reply.typing && !view.value.box) restoreTyping(reply.typing);
  }

  function checkRoute() {
    const route = routeKey(location.href);
    if (route === lastRoute) return;
    lastRoute = route;
    found.clear();
    const { box } = view.value;
    set({
      pins: [],
      openPin: null,
      ...(box
        ? { box: { ...box, message: 'The page changed. Your note keeps what you picked.' } }
        : {}),
    });
    // Let the new route draw before looking for its notes.
    window.setTimeout(() => void hello(false).catch(() => undefined), 100);
  }

  /** At most twice a second while the page changes. */
  function scheduleAttach() {
    if (attachTimer !== undefined || !notes.length) return;
    // On a very long page a look takes a while, so there it comes less often: finding the notes
    // again must never cost the page more than a small part of its time.
    const wait = Math.max(0, lastAttach + Math.max(500, attachCost * 20) - performance.now());
    attachTimer = window.setTimeout(() => {
      attachTimer = undefined;
      void runAttach();
    }, wait);
  }

  /** In slices, so that a page with many notes stays smooth. */
  async function runAttach() {
    // Values being tried are not the page's own, so nothing is judged by them.
    if (preview.active()) return;
    const run = ++attachRun;
    lastAttach = performance.now();
    const attacher: Attacher = createAttacher(extraMasks);
    let slice = performance.now();
    let cost = 0;
    for (const note of notes) {
      if (run !== attachRun) return;
      if (note.places.length === 0) continue;
      const result = attacher(note);
      found.set(note.id, result);
      // While the page is still coming in, a part that is not there yet is not lost.
      const early = result.state === 'lost' && document.readyState === 'loading';
      if (note.attach !== result.state && !early) {
        note.attach = result.state;
        quietly({ type: 'note/patch', id: note.id, attach: result.state });
      }
      if (performance.now() - slice > 30) {
        cost += performance.now() - slice;
        await new Promise((resolve) => setTimeout(resolve, 0));
        slice = performance.now();
      }
    }
    if (run !== attachRun) return;
    attachCost = cost + performance.now() - slice;
    redraw();
  }

  function pins(): Pin[] {
    const out: Pin[] = [];
    let pageNotes = 0;
    for (const note of notes) {
      if (note.places.length === 0) {
        out.push({ note, state: 'attached', x: 8 + 40 * pageNotes++, y: 8 });
        continue;
      }
      const at = found.get(note.id);
      if (!at?.element?.isConnected || at.state === 'lost') continue;
      // No pin where the element cannot be seen: it would point at something else.
      const rect = visibleRect(at.element);
      if (!rect || (notes.length <= 60 && isCovered(at.element, rect))) continue;
      out.push({
        note,
        state: at.state,
        // On the top left corner, standing on the edge, so that it covers little of the part.
        x: Math.max(3, Math.min(rect.left, innerWidth - 40)),
        y: Math.max(3, Math.min(rect.top - 20, innerHeight - 30)),
      });
    }
    return out;
  }

  /** Only the part that shows. A box of no size draws nothing. */
  function outlineOf(target: Element | Range, kind: string): Outline {
    const r = 'startContainer' in target ? viewportRect(target) : visibleRect(target);
    return r
      ? { x: r.x, y: r.y, width: r.width, height: r.height, kind }
      : { x: -9999, y: -9999, width: 0, height: 0, kind };
  }

  const components = new WeakMap<Element, string>();
  function componentFor(element: Element): string {
    if (!isDev()) return '';
    let name = components.get(element);
    if (name === undefined) {
      name = cleanText(componentOf(askProbe(element, channel)?.levels ?? []) ?? '', 60);
      components.set(element, name);
    }
    return name;
  }

  let drawn = '';
  function follow() {
    const { box, pins: shown } = view.value;
    if (!box) picker?.look();
    if (picking() === 'element' && framesDue()) scheduleRedraw();
    const tracked = box ? box.elements : picking() === 'element' && hover ? [hover] : [];
    const moving = [...found.values()].flatMap((f) => (f.element ? [f.element] : []));
    if (!tracked.length && !shown.length && !moving.length) return;
    const now = [...tracked, ...moving]
      .map((el) => {
        const r = el.getBoundingClientRect();
        return `${Math.round(r.x)},${Math.round(r.y)},${getComputedStyle(el).opacity}`;
      })
      .join(';');
    if (now === drawn) return;
    drawn = now;
    scheduleRedraw();
  }

  let chasing = 0;
  /**
   * While picking is on, the highlight keeps up with what slides under the mouse in every
   * frame. A highlight that lags behind would show one thing and pick another.
   */
  function chase() {
    chasing = 0;
    if (!host || picking() !== 'element' || document.hidden) return;
    picker?.look();
    const spot = () => {
      if (!hover?.isConnected) return '';
      const r = hover.getBoundingClientRect();
      return `${r.x},${r.y},${r.width},${r.height}`;
    };
    if (frame || spot() !== chased) {
      // In this frame, not the next.
      cancelAnimationFrame(frame);
      redraw();
    }
    chased = spot();
    chasing = requestAnimationFrame(chase);
  }
  let chased = '';

  function redraw() {
    frame = 0;
    if (!chasing && picking() === 'element') chasing = requestAnimationFrame(chase);
    const { box } = view.value;
    const mode = picking();
    const outlines: Outline[] = [];
    let tag: Tag | null = null;
    if (box) {
      const kind = 'selected';
      if (box.range) outlines.push(outlineOf(box.range, kind));
      else if (box.area) {
        outlines.push({
          x: box.area.x - scrollX,
          y: box.area.y - scrollY,
          width: box.area.width,
          height: box.area.height,
          kind: 'area',
        });
      } else if (box.target !== 'page') {
        // The others it will be done to as well.
        if (box.draft.appliesTo === 'all-similar' && box.elements[0]) {
          for (const el of similarTo(box.elements[0]).all.slice(0, 80)) {
            if (!box.elements.includes(el)) outlines.push(outlineOf(el, 'also'));
          }
        }
        for (const el of box.elements) if (el.isConnected) outlines.push(outlineOf(el, kind));
      }
      if (hint?.isConnected) outlines.push(outlineOf(hint, 'hover'));
      if (box.adding && hover?.isConnected && !box.elements.includes(hover)) {
        outlines.push(outlineOf(hover, 'hover'));
      }
    } else if (mode === 'element' && hover?.isConnected) {
      const outline = outlineOf(hover, 'hover');
      outlines.push(outline);
      tag = { label: labelOf(hover, mask()), more: componentFor(hover), at: outline };
    }
    if (words && !box && mode === 'element') {
      const at = outlineOf(words, 'selected');
      outlines.push(at);
      if (!hover) tag = { label: 'Click the selected words to note them', more: '', at };
    }
    set({ outlines, tag, pins: pins(), covers: covers() });
  }

  function covers(): View['covers'] {
    if (picking() !== 'element') return [];
    return closedFrames().flatMap((element) => {
      const r = element.isConnected ? visibleRect(element) : null;
      if (!r || r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight) return [];
      return [{ element, x: r.x, y: r.y, width: r.width, height: r.height }];
    });
  }

  let framesSeen: { at: number; list: Element[] } = { at: Number.NEGATIVE_INFINITY, list: [] };
  /** The page has gained or lost parts since the frames were looked for. */
  let framesOld = true;
  const framesDue = () => framesOld && performance.now() - framesSeen.at > 500;
  /**
   * Frames of other sites, wherever they are: an advert is often one inside a frame of the page
   * itself, and a web component can hold one. Looked for now and then only, since that means
   * going through the whole page.
   */
  function closedFrames(): Element[] {
    if (framesDue()) {
      framesOld = false;
      const long = document.getElementsByTagName('*').length > 50_000;
      const list: Element[] = [];
      const visit = (roots: Root[]) => {
        for (const root of roots) {
          for (const frame of root.querySelectorAll('iframe, frame')) {
            const inside = frameDocument(frame);
            if (!inside) list.push(frame);
            else if (long) visit([inside]);
          }
        }
      };
      visit(long ? [document] : allRoots());
      framesSeen = { at: performance.now(), list };
    }
    return framesSeen.list;
  }

  /** Says so when only the outside of something can be noted. */
  function outerOnly(element: Element): string | undefined {
    if (element.localName === 'canvas')
      return 'A canvas has no parts to pick, so this notes all of it.';
    if (element.matches('iframe, frame') && !frameDocument(element)) {
      return 'This frame belongs to another site, so only the frame itself is noted.';
    }
    if (!element.shadowRoot && shadowOf(element)) {
      return 'What is inside this is closed off, so this notes the outside.';
    }
    return undefined;
  }

  function scheduleRedraw() {
    if (!frame) frame = requestAnimationFrame(redraw);
  }

  // ---- Picking ----

  /**
   * How a click is taken now. A mode chosen from the toolbar stays; otherwise picking lasts
   * as long as the keys are held.
   */
  function picking(): PickMode {
    const { mode, held, editor, box } = view.value;
    if (editor) return 'idle';
    if (mode !== 'idle') return mode;
    return held || box?.adding ? 'element' : 'idle';
  }

  function onKeys(keys: Modifiers | null): boolean {
    const held = !!keys && isHolding(settings.hold, keys);
    if (held === view.value.held) return false;
    set({ held });
    if (!held && view.value.mode === 'idle') {
      hover = null;
      hoverChain = [];
    }
    scheduleRedraw();
    return held;
  }

  function guideTo(guide: 'last' | 'done') {
    settings = { ...settings, guide };
    quietly({ type: 'overlay/guide', guide });
    set({});
  }

  function setMode(mode: PickMode) {
    if (mode === view.value.mode) return;
    set({ mode, repin: mode === 'idle' ? null : view.value.repin });
    hover = null;
    redraw();
    quietly({ type: 'overlay/mode', picking: mode !== 'idle' });
  }

  function onHover(element: Element | null) {
    const { box } = view.value;
    if ((box && !box.adding) || element === hover) return;
    // A highlight moved with the arrow keys stays until the mouse leaves it.
    if (element && steered && hover?.isConnected && hover.contains(element)) return;
    hover = element;
    hoverChain = [];
    steered = false;
    scheduleRedraw();
  }

  const blank = (patch: Partial<Draft> = {}): Draft => ({
    kind: 'change',
    remark: '',
    appliesTo: 'unset',
    screenMode: 'any',
    errors: [],
    scope: 'page',
    ...patch,
  });

  const boxIsBusy = (box: BoxState) =>
    box.draft.remark.trim() !== '' || !!box.draft.textEdit || !!box.draft.tried?.length;

  /** Puts what the box says on the page, or takes it off again. */
  function syncPreview() {
    const { box } = view.value;
    const element = box?.elements[0];
    if (box?.target !== 'element' || !element) {
      preview.clear();
      return;
    }
    const elements = box.draft.appliesTo === 'all-similar' ? similarTo(element).all : [element];
    // The picked one first: it is the one that gets the words.
    preview.show(
      [element, ...elements.filter((el) => el !== element)],
      box.draft.tried ?? [],
      box.draft.textEdit?.to,
    );
    if (box.before) preview.compare(true);
    scheduleRedraw();
  }

  const pageNow = (): NoteDraft['page'] => ({
    url: cleanUrl(location.href),
    origin: originOf(location.href),
    routeKey: routeKey(location.href).slice(0, 2000),
    title: cleanText(document.title, LIMITS.short),
  });

  /**
   * Reads the page and takes the picture at the moment of the pick. Later it may show
   * something else: a slideshow moves on, a menu closes, another page is opened.
   */
  function readNow(elements: Element[], range?: Range, area?: Rect): Picked {
    const shot = `${channel}-${++shots}`;
    const taken = pictures.expect(shot, elements, range, area);
    void send({ type: 'shot/request', noteId: shot, which: 'pick' })
      .then((raw) => {
        const reply = okReplySchema.safeParse(raw);
        const picture = reply.success ? reply.data.picture : undefined;
        const why = reply.success ? reply.data.error : undefined;
        setShot(
          shot,
          picture
            ? {
                state: 'there',
                type: picture.type,
                bytes: fromBase64(picture.data),
                mark: picture.mark,
              }
            : { state: 'none', why: why ?? 'The picture could not be taken.' },
        );
      })
      .catch(() => setShot(shot, { state: 'none', why: 'The picture could not be taken.' }))
      .finally(taken);
    return {
      page: pageNow(),
      screen: {
        width: Math.max(1, Math.round(innerWidth)),
        height: Math.max(1, Math.round(innerHeight)),
        dpr: Math.min(10, Math.max(0.1, devicePixelRatio || 1)),
      },
      shot,
      answers: isDev() ? elements.map((el) => askProbe(el, channel)) : [],
    };
  }

  /** Shows a picture in the box it was taken for, if that is still open. */
  function setShot(name: string, shot: Shot) {
    const { box } = view.value;
    if (box?.picked.shot === name) set({ box: { ...box, shot } });
  }

  /** Once more, of what is picked now. What the note says about the page stays as it was. */
  function retake() {
    const { box } = view.value;
    if (!box) return;
    discard(box);
    const { shot } = readNow(box.elements, box.range, box.area);
    set({ box: { ...box, shot: { state: 'wait' }, picked: { ...box.picked, shot } } });
  }

  const discard = (box: BoxState | null) => {
    if (box) quietly({ type: 'shot/discard', shot: box.picked.shot });
  };

  function openBox(next: Partial<BoxState> & Pick<BoxState, 'target' | 'elements'>) {
    discard(view.value.box);
    preview.clear();
    const only = next.target === 'element' ? next.elements[0] : undefined;
    const words = only && !isMasked(only, mask()) ? onlyText(only)?.nodeValue : undefined;
    hint = null;
    const box: BoxState = {
      id: `${channel}-${++boxes}`,
      shot: { state: 'wait' },
      picked: readNow(next.elements, next.range, next.area),
      places: next.elements.map((el) => fingerprint(el, extraMasks)),
      chain: [],
      draft: blank(),
      saving: false,
      armed: false,
      blurs: 0,
      adding: false,
      trying: false,
      before: false,
      ...(only ? { current: currentValues(only) } : {}),
      ...(words ? { words: cleanText(words, 2000) } : {}),
      ...next,
    };
    set({ box, editor: null, openPin: null });
    syncPreview();
    redraw();
    reportBox();
  }

  function reportBox() {
    const box = view.value.box;
    quietly({
      type: 'overlay/box',
      box: box
        ? {
            id: box.id,
            title: titleOf(box).slice(0, 300),
            similar: box.target === 'element' ? (box.places[0]?.similar ?? 1) : 1,
            kind: box.draft.kind,
            remark: box.draft.remark,
          }
        : null,
    });
  }

  function onPick(hit: Element, add: boolean) {
    const { box, repin } = view.value;
    // What is highlighted is what is picked.
    const element = steered && !box && hover?.isConnected && hover.contains(hit) ? hover : hit;
    steered = false;
    if (repin) {
      void pinAgain(repin, element);
      return;
    }
    if (box) {
      if ((add || box.adding) && (box.target === 'element' || box.target === 'elements')) {
        const at = box.elements.indexOf(element);
        const elements =
          at === -1 ? [...box.elements, element] : box.elements.filter((e) => e !== element);
        if (!elements.length || elements.length > LIMITS.places) return;
        discard(box);
        preview.clear();
        const { textEdit: _words, tried: _tried, ...draft } = box.draft;
        set({
          box: {
            ...box,
            // Values are tried on one element only.
            ...(elements.length > 1 ? { draft, trying: false } : {}),
            picked: readNow(elements),
            shot: { state: 'wait' },
            target: elements.length > 1 ? 'elements' : 'element',
            elements,
            places: elements.map((el) => fingerprint(el, extraMasks)),
          },
        });
        redraw();
        reportBox();
        return;
      }
      if (box.elements.includes(element)) return;
      if (boxIsBusy(box)) {
        // Moving a written remark to another element would be too easy to miss.
        set({ box: { ...box, message: 'Save or cancel this note first.' } });
        return;
      }
    }
    hover = null;
    const message = outerOnly(element);
    openBox({ target: 'element', elements: [element], ...(message ? { message } : {}) });
  }

  function onDoublePick(element: Element) {
    const { box } = view.value;
    if (box && (boxIsBusy(box) || box.target !== 'element')) return;
    if (isMasked(element, mask())) return;
    const found = editableText(element);
    if (found === null) return;
    const from = cleanText(found, 2000);
    discard(view.value.box);
    preview.clear();
    set({
      box: null,
      editor: { element, from, value: from, style: editorStyle(element) },
      outlines: [],
      tag: null,
    });
    reportBox();
  }

  function finishEdit(keep: boolean) {
    const editor = view.value.editor;
    if (!editor) return;
    set({ editor: null });
    if (!editor.element.isConnected) return;
    const to = editor.value.trim();
    const changed = keep && to !== '' && to !== editor.from;
    openBox({
      target: 'element',
      elements: [editor.element],
      draft: blank(changed ? { textEdit: { from: editor.from, to } } : {}),
    });
    if (changed) keepTyping();
  }

  function onText(range: Range) {
    if (view.value.box && boxIsBusy(view.value.box)) return;
    const node = range.commonAncestorContainer;
    const element = node.nodeType === 1 ? (node as Element) : node.parentElement;
    if (!element || isMasked(element, mask())) return;
    const lead = element.ownerDocument.createRange();
    lead.selectNodeContents(element);
    lead.setEnd(range.startContainer, range.startOffset);
    const trail = element.ownerDocument.createRange();
    trail.selectNodeContents(element);
    trail.setStart(range.endContainer, range.endOffset);
    const quote = {
      text: cleanText(range.toString(), 1000),
      before: cleanText(lead.toString().slice(-80), 200).slice(-40),
      after: cleanText(trail.toString(), 40),
    };
    const place = { ...fingerprint(element, extraMasks), quote };
    openBox({ target: 'text', elements: [element], places: [place], range });
  }

  function onArea(start: { x: number; y: number }, end: { x: number; y: number }, done: boolean) {
    const rect = {
      x: Math.min(start.x, end.x),
      y: Math.min(start.y, end.y),
      width: Math.abs(end.x - start.x),
      height: Math.abs(end.y - start.y),
    };
    if (view.value.box && boxIsBusy(view.value.box)) return;
    if (!done) {
      discard(view.value.box);
      preview.clear();
      set({ box: null, outlines: [{ ...rect, kind: 'area' }] });
      return;
    }
    if (rect.width < 8 || rect.height < 8) {
      set({ outlines: [] });
      return;
    }
    const { parent, inside } = elementsIn(rect);
    if (!parent) return;
    const elements = [parent, ...inside.filter((el) => el !== parent)];
    const places = elements.map((el, i) => ({
      ...fingerprint(el, extraMasks),
      ...(i === 0 ? { isParent: true } : {}),
    }));
    openBox({
      target: 'area',
      elements,
      places,
      area: { ...rect, x: rect.x + scrollX, y: rect.y + scrollY },
    });
  }

  function openPage() {
    const { box } = view.value;
    if (box && boxIsBusy(box)) return;
    openBox({ target: 'page', elements: [], places: [] });
  }

  const shown = (el: Element) => {
    if (el.localName === HOST_TAG || /^(script|style|template|noscript|br)$/.test(el.localName))
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  /** Moves the highlight with the keyboard, for picking without a mouse. */
  function walk(direction: 'up' | 'down' | 'left' | 'right') {
    if (!hover?.isConnected) {
      hover = [...document.body.children].find(shown) ?? null;
      hoverChain = [];
    } else if (direction === 'up' || direction === 'down') {
      step(direction);
      return;
    } else {
      let next: Element | null = hover;
      do next = direction === 'right' ? next.nextElementSibling : next.previousElementSibling;
      while (next && !shown(next));
      if (!next) return;
      hover = next;
      hoverChain = [];
    }
    steered = true;
    hover?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    redraw();
  }

  /**
   * The next box out that looks different. Wrappers of the same size are passed over: the
   * highlight would not move, and the step would seem not to work.
   */
  function outerOf(element: Element): Element | null {
    const was = viewportRect(element);
    let next = parentOf(element);
    while (next && next !== document.body && next !== document.documentElement) {
      const r = viewportRect(next);
      const same = (a: number, b: number) => Math.abs(a - b) < 2;
      if (
        !(
          same(r.x, was.x) &&
          same(r.y, was.y) &&
          same(r.width, was.width) &&
          same(r.height, was.height)
        )
      ) {
        return next;
      }
      next = parentOf(next);
    }
    return null;
  }

  /** The note goes over to another box, with what was typed. */
  function moveTo(box: BoxState, next: Element, chain: Element[]) {
    // Another box starts its trials afresh.
    discard(box);
    preview.clear();
    hint = null;
    const { textEdit: _words, tried: _tried, ...draft } = box.draft;
    const picked = readNow([next]);
    const words = isMasked(next, mask()) ? undefined : onlyText(next)?.nodeValue;
    set({
      box: {
        ...box,
        draft,
        picked,
        shot: { state: 'wait' },
        elements: [next],
        places: [fingerprint(next, extraMasks)],
        current: currentValues(next),
        words: words ? cleanText(words, 2000) : undefined,
        chain,
      },
    });
    redraw();
    reportBox();
    keepTyping();
  }

  const crumbName = (element: Element): string =>
    componentFor(element) ||
    (/^(div|span)$/.test(element.localName) && classWord(element)) ||
    (isDrawing(element) && 'Drawing') ||
    (KIND_WORDS_SHORT[element.localName] ??
      (/^h[1-6]$/.test(element.localName) ? 'Heading' : element.localName));

  /** Up to three boxes around the picked one, itself, and those stepped up from. */
  function crumbsOf(box: BoxState): Crumb[] {
    const current = box.elements[0];
    if (box.target !== 'element' || !current?.isConnected) return [];
    const point = (element: Element) => (on: boolean) => {
      hint = on ? element : hint === element ? null : hint;
      scheduleRedraw();
    };
    const crumbs: Crumb[] = [
      { name: crumbName(current), here: true, pick: () => undefined, point: () => undefined },
    ];
    let below = [...box.chain, current];
    for (let el = outerOf(current); el && crumbs.length < 4; el = outerOf(el)) {
      const [target, chain] = [el, below];
      crumbs.unshift({
        name: crumbName(target),
        here: false,
        pick: () => moveTo(box, target, chain),
        point: point(target),
      });
      below = [...below, target];
    }
    for (let i = box.chain.length - 1; i >= 0 && crumbs.length < 6; i--) {
      const target = box.chain[i];
      if (!target?.isConnected) break;
      crumbs.push({
        name: crumbName(target),
        here: false,
        pick: () => moveTo(box, target, box.chain.slice(0, i)),
        point: point(target),
      });
    }
    return crumbs;
  }

  function step(direction: 'up' | 'down') {
    const { box } = view.value;
    if (box) {
      if (box.target !== 'element') return;
      const current = box.elements[0];
      const next =
        direction === 'up' ? current && outerOf(current) : box.chain[box.chain.length - 1];
      if (!current || !next) return;
      moveTo(box, next, direction === 'up' ? [...box.chain, current] : box.chain.slice(0, -1));
      return;
    }
    if (!hover) return;
    const next =
      direction === 'up'
        ? outerOf(hover)
        : (hoverChain.pop() ?? [...hover.children].find(shown) ?? null);
    if (!next || next === document.documentElement || next === document.body) return;
    if (direction === 'up') hoverChain.push(hover);
    hover = next;
    steered = true;
    redraw();
  }

  // ---- Keys ----

  function onKey(event: KeyboardEvent, own: boolean): boolean {
    const { box, editor, held } = view.value;
    const mode = picking();
    if (own && menuKey(event)) return true;
    if (event.code === 'KeyF' && (held || (event.altKey && event.shiftKey))) {
      freeze(!view.value.frozen);
      return true;
    }
    if (editor) {
      if (event.key === 'Escape') finishEdit(false);
      else if (event.key === 'Enter' && !event.shiftKey) finishEdit(true);
      else return false;
      return true;
    }
    const inBox = own && shadow?.activeElement?.localName === 'textarea';
    // With the page in use, its own Ctrl+Enter is left alone.
    if (
      box &&
      event.key === 'Enter' &&
      (event.ctrlKey || event.metaKey) &&
      (own || mode !== 'idle')
    ) {
      void save();
      return true;
    }
    if (box && event.key === 'Escape') {
      onEscape(box);
      return true;
    }
    if (
      inBox &&
      box &&
      !box.draft.remark &&
      (event.key === 'ArrowUp' || event.key === 'ArrowDown')
    ) {
      step(event.key === 'ArrowUp' ? 'up' : 'down');
      return true;
    }
    if (own || mode === 'idle') return false;
    if (event.key === 'Escape') {
      setMode('idle');
      return true;
    }
    const arrow = /^Arrow(Up|Down|Left|Right)$/.exec(event.key)?.[1]?.toLowerCase();
    if (box) {
      // The arrows still change the pick. A letter is part of a note that lost the focus.
      if (arrow !== 'up' && arrow !== 'down') return false;
      step(arrow);
      return true;
    }
    if (!held && (event.ctrlKey || event.metaKey || event.altKey)) return false;
    const focused = document.activeElement;
    if (focused?.matches('input,textarea,select,[contenteditable=""],[contenteditable="true"]'))
      return false;
    if (arrow && mode === 'element') {
      walk(arrow as 'up' | 'down' | 'left' | 'right');
      return true;
    }
    if (event.key === 'Enter' && mode === 'element' && !box && hover?.isConnected) {
      onPick(hover, false);
      return true;
    }
    // While the keys are held, letters belong to the browser's own shortcuts.
    if (held) return false;
    const key = event.key.toLowerCase();
    if (key === 'f') freeze(!view.value.frozen);
    else if (key === 'e') setMode('element');
    else if (key === 't') setMode('text');
    else if (key === 'a') setMode('area');
    else if (key === 'p') openPage();
    else return false;
    return true;
  }

  // What the freeze stopped. Only that moves again: an animation that had ended would
  // otherwise play a second time, and one the page had paused would start.
  let halted: (() => void)[] = [];

  function freeze(on: boolean) {
    if (on === view.value.frozen) return;
    set({ frozen: on });
    if (on) {
      halted = document
        .getAnimations()
        .filter((animation) => animation.playState === 'running')
        .map((animation) => {
          animation.pause();
          return () => animation.play();
        });
      for (const video of document.querySelectorAll('video')) {
        if (video.paused) continue;
        video.pause();
        halted.push(() => void video.play().catch(() => undefined));
      }
      toast('The page is frozen');
    } else {
      for (const go of halted) go();
      halted = [];
      set({ toast: null });
    }
  }

  // ---- The note box ----

  function change(patch: Partial<Draft>) {
    const { box } = view.value;
    if (!box) return;
    const draft = { ...box.draft, ...patch };
    if (patch.kind === 'fix' && box.draft.kind !== 'fix') {
      draft.errors = isDev()
        ? readErrors(channel)
            .slice(-LIMITS.errors)
            .map((line) => cleanText(hidePaths(line), LIMITS.short))
            .filter(Boolean)
        : [];
    }
    const { message: _gone, ...rest } = box;
    set({ box: { ...rest, draft, armed: false } });
    keepTyping();
    if (patch.kind && patch.kind !== box.draft.kind) reportBox();
    if ('appliesTo' in patch) syncPreview();
  }

  function typingOf(box: BoxState): Typing | null {
    if (!boxIsBusy(box)) return null;
    return {
      kind: box.draft.kind,
      remark: box.draft.remark,
      ...(box.draft.textEdit ? { textEdit: box.draft.textEdit } : {}),
      ...(box.draft.tried?.length ? { tried: box.draft.tried } : {}),
      target: box.target === 'page' ? box.draft.scope : 'element',
      selector: box.places[0]?.selector ?? '',
      label: box.places[0]?.label ?? '',
    };
  }

  function flushTyping() {
    clearTimeout(typingTimer);
    typingTimer = undefined;
    const { box } = view.value;
    if (box) quietly({ type: 'typing/save', url: box.picked.page.url, typing: typingOf(box) });
  }

  function keepTyping() {
    clearTimeout(typingTimer);
    typingTimer = window.setTimeout(flushTyping, 250);
  }

  function restoreTyping(typing: Typing) {
    const draft = blank({
      kind: typing.kind,
      remark: typing.remark,
      ...(typing.textEdit ? { textEdit: typing.textEdit } : {}),
      ...(typing.tried ? { tried: typing.tried } : {}),
    });
    if (typing.target !== 'element') {
      openBox({
        target: 'page',
        elements: [],
        places: [],
        draft: { ...draft, scope: typing.target },
      });
      return;
    }
    // The same address in the page can hold something else after a reload.
    const at = queryDeep(typing.selector)[0];
    const element = at && (!typing.label || labelOf(at, mask()) === typing.label) ? at : undefined;
    if (element) openBox({ target: 'element', elements: [element], draft });
    else {
      openBox({
        target: 'page',
        elements: [],
        places: [],
        draft,
        message:
          'The part you were writing about is not here now, so this notes the whole page. To note a part, copy your text and pick it again.',
      });
    }
  }

  function closeBox() {
    clearTimeout(typingTimer);
    typingTimer = undefined;
    const url = view.value.box?.picked.page.url ?? location.href.slice(0, 4000);
    discard(view.value.box);
    preview.clear();
    set({ box: null, outlines: [], tag: null });
    quietly({ type: 'typing/save', url, typing: null });
    reportBox();
  }

  function onEscape(box: BoxState) {
    if (!boxIsBusy(box) || box.armed) closeBox();
    else set({ box: { ...box, armed: true, message: 'Press Esc again to throw this note away.' } });
  }

  function lostFocus() {
    // Wait for the focus to land somewhere.
    window.setTimeout(() => {
      const { box } = view.value;
      if (!box || box.saving || document.activeElement === host || !document.hasFocus()) return;
      // Using the page while a note is open is ordinary.
      if (performance.now() - lastPress < 600) return;
      set({ box: { ...box, blurs: box.blurs + 1 } });
    }, 50);
  }

  function draftNote(box: BoxState): NoteDraft {
    const target =
      box.target === 'page' ? (box.draft.scope === 'site' ? 'site' : 'page') : box.target;
    return {
      kind: box.draft.kind,
      target,
      remark: box.draft.remark.slice(0, LIMITS.remark),
      ...(box.draft.textEdit ? { textEdit: box.draft.textEdit } : {}),
      ...(box.draft.tried?.length ? { tried: box.draft.tried } : {}),
      appliesTo: box.draft.appliesTo,
      screen: { mode: box.draft.screenMode, ...box.picked.screen },
      page: box.picked.page,
      places: box.places.slice(0, LIMITS.places),
      ...(box.area ? { area: box.area } : {}),
      errors: box.draft.kind === 'fix' ? box.draft.errors : [],
    };
  }

  async function save() {
    const { box } = view.value;
    if (!box || box.saving || !boxIsBusy(box)) return;
    // The page goes back to its own values before anything else happens.
    preview.clear();
    set({ box: { ...box, saving: true, before: false } });
    let reply: ReturnType<typeof draftReplySchema.parse>;
    try {
      reply = draftReplySchema.parse(
        await send({ type: 'note/draft', draft: draftNote(box), shot: box.picked.shot }),
      );
    } catch {
      reply = { ok: false, error: 'DOMNote could not save the note. Your text is still here.' };
    }
    if (!reply.ok) {
      set({ box: { ...box, saving: false, message: reply.error } });
      syncPreview();
      return;
    }
    const { note } = reply;
    notes = [...notes.filter((n) => n.id !== note.id), note];
    // The guide goes on to where the notes are found.
    if (isGuiding({ guide: settings.guide, learned })) guideTo('last');
    learned = true;
    const pinned = box.elements[0];
    if (pinned) {
      note.attach = 'attached';
      found.set(note.id, { state: 'attached', element: pinned });
    }
    clearTimeout(typingTimer);
    set({ box: null, outlines: [], tag: null });
    reportBox();
    redraw();
    toast(`N${note.number} saved`, { name: 'Undo', run: () => void undoSave(note) });
    void lookUp(note.id, note.places, box.picked.answers);
  }

  /** Takes a note back that has only just been saved. */
  async function undoSave(note: Note) {
    const reply = okReplySchema.safeParse(
      await send({ type: 'note/undo', id: note.id }).catch(() => null),
    );
    if (!reply.success || !reply.data.ok) {
      toast(`N${note.number} could not be taken back. Delete it in the side panel.`);
      return;
    }
    notes = notes.filter((n) => n.id !== note.id);
    found.delete(note.id);
    redraw();
    toast(`N${note.number} taken back`);
  }

  /** Runs after saving and never holds it up. */
  async function lookUp(id: string, places: Place[], answers: ReturnType<typeof askProbe>[]) {
    if (!answers.some(Boolean)) return;
    const sources: Source[] = [];
    for (const [i, place] of places.entries()) {
      const answer = answers[i];
      const source = answer ? await resolveSource(answer, location.href).catch(() => null) : null;
      sources.push(source ? { ...source, clues: place.source.clues } : place.source);
    }
    const framework = answers.find((a) => a)?.framework;
    quietly({ type: 'note/patch', id, sources, ...(framework ? { framework } : {}) });
  }

  // ---- Re-pinning ----

  async function pinAgain(noteId: string, element: Element) {
    const note = notes.find((n) => n.id === noteId);
    set({ repin: null, openPin: null });
    if (!note?.places.length) return;
    const old = pinPlace(note);
    const next: Place = {
      ...fingerprint(element, extraMasks),
      ...(old?.quote ? { quote: old.quote } : {}),
      ...(old?.isParent ? { isParent: true } : {}),
    };
    const places = note.places.map((p) => (p === old ? next : p));
    const answers = isDev()
      ? places.map((p) => (p === next ? askProbe(element, channel) : null))
      : [];
    const reply = okReplySchema.parse(await send({ type: 'note/patch', id: noteId, places }));
    if (!reply.ok) return;
    note.places = places;
    note.attach = 'attached';
    found.set(noteId, { state: 'attached', element });
    redraw();
    if (!settings.keepPicking) setMode('idle');
    toast(`N${note.number} is pinned here`);
    await lookUp(noteId, places, answers);
  }

  function confirmPlace(noteId: string) {
    const element = found.get(noteId)?.element;
    if (element) void pinAgain(noteId, element);
  }

  function repick(noteId: string) {
    const { box } = view.value;
    // A note half written is worth more than the pin.
    if (box && boxIsBusy(box)) {
      set({ openPin: null, box: { ...box, message: 'Save or cancel this note first.' } });
      return;
    }
    set({ repin: noteId, openPin: null, box: null });
    setMode('element');
  }

  // ---- Going to a note ----

  async function flash(noteId: string, takeNow: boolean): Promise<OkReply> {
    for (let attempt = 0; attempt < 10; attempt++) {
      if (!notes.some((n) => n.id === noteId)) await hello(false);
      else await runAttach();
      const note = notes.find((n) => n.id === noteId);
      const element = found.get(noteId)?.element;
      if (note && (element || note.places.length === 0)) break;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    const note = notes.find((n) => n.id === noteId);
    if (!note) return { ok: false, error: 'That note is not on this page.' };
    const at = found.get(noteId);
    if (note.places.length && (!at?.element || at.state === 'lost')) {
      const error = `N${note.number} is not on this page.`;
      toast(error);
      return { ok: false, error };
    }
    at?.element?.scrollIntoView({ block: 'center', inline: 'nearest' });
    await pictures.painted();
    let result: OkReply = { ok: true };
    if (takeNow && at?.state === 'maybe') {
      // A picture of what may be another element would pass for proof of the change.
      const error = `N${note.number} may be in the wrong place, so no new picture was taken. Check its pin.`;
      toast(error);
      result = { ok: false, error };
    } else if (takeNow) {
      result = okReplySchema.parse(await send({ type: 'shot/request', noteId, which: 'now' }));
      if (!result.ok) toast(result.error ?? 'No new picture was taken.');
    } else if (!note.imageId && note.status === 'open' && at?.state !== 'maybe') {
      // It has none yet, and here is the chance to take it.
      await send({ type: 'shot/request', noteId, which: 'before' }).catch(() => undefined);
    }
    if (at?.element) {
      set({ flash: outlineOf(at.element, 'flash') });
      window.setTimeout(() => set({ flash: null }), 2000);
    }
    redraw();
    return result;
  }

  // ---- Messages ----

  async function handle(message: OverlayMessage): Promise<unknown> {
    if (message.type === 'overlay/stop') {
      unmount(false);
      return { ok: true };
    }
    if (message.type === 'shot/measure' || message.type === 'shot/after') {
      return pictures.measure(message.noteId, message.which, message.type === 'shot/after');
    }
    const fresh = !host;
    if (fresh && message.type === 'overlay/refresh') return { ok: false };
    mount();
    switch (message.type) {
      case 'overlay/start':
        await hello(fresh);
        if (message.picking) setMode('element');
        break;
      case 'overlay/refresh':
        await hello(false);
        break;
      case 'overlay/flash':
        return flash(message.noteId, message.takeNow);
      case 'overlay/repin':
        await hello(false);
        repick(message.noteId);
        break;
      case 'overlay/save-box':
        change({
          kind: message.kind,
          remark: message.remark,
          // "Not said" in the panel does not undo a choice made on the page.
          ...(message.appliesTo === 'unset' ? {} : { appliesTo: message.appliesTo }),
        });
        await save();
        return { ok: !view.value.box };
    }
    return { ok: true };
  }

  // ---- The view ----

  function titleOf(box: BoxState): string {
    if (box.target === 'page') return box.draft.scope === 'site' ? 'Whole site' : 'Whole page';
    if (box.target === 'area') return 'An area';
    if (box.target === 'text') return `"${box.places[0]?.quote?.text ?? ''}" selected words`;
    if (box.target === 'elements') return `${box.elements.length} parts`;
    return box.places[0]?.label ?? 'Element';
  }

  let beside: { of: unknown[]; rect: DOMRect | null } | null = null;
  /**
   * Where the noted part was when the box came to it. A part that keeps moving must not drag
   * the box along: its buttons would slip away from under the mouse.
   */
  function besideWhat(box: BoxState): DOMRect | null {
    const first = box.elements[0];
    const of = [box.area ?? box.range ?? first, scrollX, scrollY, innerWidth, innerHeight];
    if (beside?.of.every((value, i) => value === of[i])) return beside.rect;
    const rect = box.area
      ? new DOMRect(box.area.x - scrollX, box.area.y - scrollY, box.area.width, box.area.height)
      : box.range
        ? viewportRect(box.range)
        : first?.isConnected
          ? viewportRect(first)
          : null;
    beside = { of, rect };
    return rect;
  }

  function boxPosition(
    box: BoxState,
    width: number,
    height: number,
  ): { left: number; top: number } {
    const rect = besideWhat(box);
    if (box.trying && innerWidth <= 700) return { left: 8, top: innerHeight };
    if (!rect || box.target === 'page') {
      return {
        left: Math.max(8, (innerWidth - width) / 2),
        top: Math.max(8, (innerHeight - height) / 3),
      };
    }
    const right = rect.right + 12;
    const left = rect.left - width - 12;
    const x =
      right + width <= innerWidth - 8
        ? right
        : left >= 8
          ? left
          : Math.min(rect.left, innerWidth - width - 8);
    const beside = x === right || x === left;
    const below = rect.bottom + 12;
    const y = beside ? rect.top : below + height <= innerHeight ? below : rect.top - height - 12;
    return { left: Math.max(8, x), top: Math.max(8, Math.min(y, innerHeight - height - 8)) };
  }

  /** The controls for trying values, for a note on one element. */
  function tryOn(box: BoxState) {
    const current = box.current;
    if (box.target !== 'element' || !current) return null;
    const update = (draft: Partial<Draft>) => {
      const now = view.value.box;
      if (!now) return;
      set({ box: { ...now, before: false, armed: false, draft: { ...now.draft, ...draft } } });
      syncPreview();
      keepTyping();
    };
    const from = (property: StyleProperty) =>
      styleChangeSchema.shape.from.safeParse(current[property]).success
        ? current[property]
        : 'auto';
    return {
      open: box.trying,
      toggle: () => set({ box: { ...box, trying: !box.trying } }),
      panel: {
        current,
        tried: box.draft.tried ?? [],
        words:
          box.words === undefined
            ? null
            : { from: box.words, to: box.draft.textEdit?.to ?? box.words },
        showingBefore: box.before,
        setValue: (property: StyleProperty, value: string | null) => {
          const rest = (view.value.box?.draft.tried ?? []).filter((t) => t.property !== property);
          const change = { property, from: from(property), to: value ?? '' };
          const good = value !== null && value !== current[property];
          update({
            tried: good && styleChangeSchema.safeParse(change).success ? [...rest, change] : rest,
          });
        },
        setWords: (value: string) => {
          const was = box.words ?? '';
          const changed = value.trim() !== '' && value.trim() !== was;
          update({ textEdit: changed ? { from: was, to: value } : undefined });
        },
        compare: (before: boolean) => {
          const now = view.value.box;
          if (!now) return;
          set({ box: { ...now, before } });
          preview.compare(before);
          scheduleRedraw();
        },
        reset: () => update({ tried: [], textEdit: undefined }),
      },
    };
  }

  function App() {
    const state = view.value;
    if (state.stale) {
      return (
        <div class="panel toast low" role="alert">
          DOMNote was updated. Reload this page to go on.
        </div>
      );
    }
    const { box, editor } = state;
    const step = guideStep({
      guide: settings.guide,
      learned,
      picking: state.held || state.mode !== 'idle',
      writing: !!box,
    });
    const guide = {
      keys: holdLabel(settings.hold, MAC),
      held: state.held,
      end: () => guideTo('done'),
    };
    return (
      <>
        <Marks outlines={state.outlines} tag={state.tag} />
        {state.covers.map((c, i) => (
          <button
            key={`cover-${i}`}
            type="button"
            class="cover"
            aria-label="Note this frame"
            style={px({ left: c.x, top: c.y, width: c.width, height: c.height })}
            // With the mouse, the picker hears it. This is for the keyboard.
            onClick={(e) => e.isTrusted && onPick(c.element, false)}
          />
        ))}
        {state.flash && (
          <div
            class="flash"
            style={px({
              left: state.flash.x - 4,
              top: state.flash.y - 4,
              width: state.flash.width + 8,
              height: state.flash.height + 8,
            })}
          />
        )}
        <Pins
          pins={state.pins}
          through={state.held || !!state.box?.adding || !!state.repin}
          open={state.openPin}
          setOpen={(openPin) => set({ openPin })}
          confirm={confirmPlace}
          repick={repick}
          openNote={(noteId) => {
            set({ openPin: null });
            quietly({ type: 'panel/open', noteId });
          }}
        />
        {editor && (
          <textarea
            class="editor"
            aria-label="New text"
            ref={(node) => {
              if (node && shadow?.activeElement !== node) {
                node.focus({ preventScroll: true });
                node.select();
              }
            }}
            value={editor.value}
            maxLength={2000}
            style={{
              ...editor.style,
              ...px({
                left: viewportRect(editor.element).x,
                top: viewportRect(editor.element).y,
                width: Math.max(120, viewportRect(editor.element).width + 8),
                height: Math.max(28, viewportRect(editor.element).height + 4),
              }),
            }}
            onInput={(e) => set({ editor: { ...editor, value: e.currentTarget.value } })}
            onBlur={() => finishEdit(true)}
          />
        )}
        {/* Before the box, so that in a short window the box lies on top of it. */}
        <Dock
          place={settings.dock}
          mode={state.mode}
          held={state.held}
          frozen={state.frozen}
          repin={!!state.repin}
          keys={guide.keys}
          count={notes.length}
          learned={learned}
          guiding={!!step}
          move={(dock) => {
            settings = { ...settings, dock };
            quietly({ type: 'overlay/dock', dock });
            set({});
          }}
          setMode={(mode) => {
            if (mode === 'idle' && state.box && !boxIsBusy(state.box)) closeBox();
            setMode(mode);
          }}
          page={openPage}
          unfreeze={() => freeze(false)}
          openPanel={() => {
            quietly({ type: 'panel/open' });
            if (settings.guide === 'last') guideTo('done');
          }}
          hide={() => unmount(true)}
        />
        {step && step !== 'write' && !state.repin && (
          <Guide {...guide} step={step} place={settings.dock} raised={!!state.toast} />
        )}
        {box && (
          <NoteBox
            key={box.target}
            title={titleOf(box)}
            draft={box.draft}
            shot={box.shot}
            retake={retake}
            crumbs={crumbsOf(box)}
            mac={MAC}
            guide={step === 'write' ? <Guide {...guide} step={step} /> : null}
            similar={box.target === 'element' ? (box.places[0]?.similar ?? 1) : 1}
            width={innerWidth}
            isPage={box.target === 'page'}
            message={box.message}
            saving={box.saving}
            position={(width, height) => boxPosition(box, width, height)}
            change={change}
            save={() => void save()}
            cancel={closeBox}
            lostFocus={lostFocus}
            usePanel={box.blurs >= 2}
            typeInPanel={() => {
              reportBox();
              toast('Write the note in the DOMNote side panel.');
            }}
            tryOn={tryOn(box)}
            more={
              box.target === 'element' || box.target === 'elements'
                ? {
                    on: box.adding,
                    toggle: () => {
                      set({ box: { ...box, adding: !box.adding } });
                      scheduleRedraw();
                    },
                  }
                : null
            }
          />
        )}
        {state.toast && (
          <div
            class={`panel toast ${settings.dock.startsWith('top') ? 'high' : 'low'}`}
            role="status"
          >
            {state.toast.text}
            {state.toast.act && (
              <button
                type="button"
                class="btn"
                onClick={(e) => {
                  if (!e.isTrusted) return;
                  set({ toast: null });
                  state.toast?.act?.run();
                }}
              >
                {state.toast.act.name}
              </button>
            )}
          </div>
        )}
      </>
    );
  }

  return {
    /** Starts without being told to: for the sample page. */
    start: () => handle({ type: 'overlay/start', picking: false }),
    listen(unwrap: (raw: unknown) => unknown = (raw) => raw) {
      chrome.runtime.onMessage.addListener((raw, sender, respond) => {
        // Only the extension itself gives orders.
        if (sender.id !== chrome.runtime.id) return false;
        const message = overlayMessageSchema.safeParse(unwrap(raw));
        if (!message.success) return false;
        void handle(message.data).then(respond, () => respond({ ok: false }));
        return true;
      });
    },
    /** For the page tests: the text of the whole page as DOMNote reads it. */
    pageText: () =>
      allRoots()
        .map((root) => ('body' in root ? visibleText(root.body, mask(), 100_000) : ''))
        .join(' '),
  };
}
