// The part of DOMNote that runs on the page: picking, the note box and the pins. It never
// touches the database. It sends what it found to the background.

import { signal } from '@preact/signals';
import { render } from 'preact';
import { cleanText, cleanUrl, hidePaths } from '../core/clean';
import {
  draftReplySchema,
  helloReplySchema,
  type MeasureReply,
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
import { type Attacher, createAttacher, type Found, pinPlace } from './attach';
import {
  allRoots,
  frameDocument,
  HOST_TAG,
  parentOf,
  queryDeep,
  shadowOf,
  viewportRect,
} from './dom';
import { fingerprint, labelOf, similarTo, visibleText } from './fingerprint';
import { isMasked, maskRects, maskSelector } from './mask';
import { type Draft, NoteBox } from './notebox';
import { type PickMode, startPicker } from './picker';
import { type Pin, Pins } from './pins';
import { createPreview, currentValues, onlyText } from './preview';
import { px } from './px';
import { askProbe, readErrors, resolveSource, watchErrors } from './source-lookup';
import { CSS_TEXT } from './styles';
import { editableText, editorStyle } from './text-edit';
import { contentMark, isCovered, visibleRect } from './visible';

type Outline = { x: number; y: number; width: number; height: number; kind: string };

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
  tag: { text: string; x: number; y: number } | null;
  pins: Pin[];
  openPin: number | null;
  toast: string | null;
  flash: Outline | null;
  /** Over frames of other sites, so that they can be picked at all. */
  covers: { element: Element; x: number; y: number; width: number; height: number }[];
  repin: string | null;
  frozen: boolean;
  stale: boolean;
  /** The keys that switch picking on are down. */
  held: boolean;
};

/** What a picture still to be taken is of, and what each part of it showed at the pick. */
type Waiting = {
  elements: Element[];
  marks: string[];
  range?: Range | undefined;
  area?: Rect | undefined;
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

const BOX_WIDTH = 320;
const MAX_AREA_PLACES = 8;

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
  let picker: ReturnType<typeof startPicker> | null = null;
  let observer: MutationObserver | null = null;
  let timers: number[] = [];

  let settings: Settings = readSettings({});
  let lastPress = Number.NEGATIVE_INFINITY;
  const preview = createPreview();
  let notes: Note[] = [];
  let extraMasks: string[] = [];
  let devOrigins: string[] = [];
  const waiting = new Map<string, Waiting>();
  let shots = 0;
  const found = new Map<string, Found>();
  let boxes = 0;
  let hover: Element | null = null;
  let hoverChain: Element[] = [];
  let lastRoute = routeKey(location.href);
  let attachRun = 0;
  let attachTimer: number | undefined;
  let lastAttach = 0;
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

  function toast(text: string) {
    set({ toast: text });
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toast: null }), 4000);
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
        if (picking() === 'idle') lastPress = performance.now();
      },
      frozen: () => view.value.frozen,
      hover: onHover,
      pick: onPick,
      doublePick: onDoublePick,
      text: onText,
      area: onArea,
      key: onKey,
      scrolled: scheduleRedraw,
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
      placeHost();
      if (records.some((r) => r.type === 'attributes' && r.attributeName === 'open')) raise();
      picker?.rescan();
      checkRoute();
      scheduleAttach();
      scheduleRedraw();
    });
    // A frame that finishes loading changes nothing in the document, yet may need a cover.
    document.addEventListener('load', scheduleRedraw, true);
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
    document.removeEventListener('load', scheduleRedraw, true);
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
    settings = { hold: reply.hold, keepPicking: reply.keepPicking };
    if (kept !== settings.keepPicking) setMode(settings.keepPicking ? 'element' : 'idle');
    notes = reply.notes;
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
    const wait = Math.max(0, lastAttach + 500 - performance.now());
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
    for (const note of notes) {
      if (run !== attachRun) return;
      if (note.places.length === 0) continue;
      const result = attacher(note);
      found.set(note.id, result);
      if (note.attach !== result.state) {
        note.attach = result.state;
        quietly({ type: 'note/patch', id: note.id, attach: result.state });
      }
      if (performance.now() - slice > 30) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        slice = performance.now();
      }
    }
    if (run === attachRun) redraw();
  }

  function pins(): Pin[] {
    const out: Pin[] = [];
    let pageNotes = 0;
    for (const note of notes) {
      if (note.places.length === 0) {
        out.push({ note, state: 'attached', x: 8 + 30 * pageNotes++, y: 8 });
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
        x: Math.max(2, Math.min(rect.right - 13, innerWidth - 34)),
        y: Math.max(2, Math.min(rect.top - 13, innerHeight - 30)),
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

  function redraw() {
    frame = 0;
    const { box } = view.value;
    const mode = picking();
    const outlines: Outline[] = [];
    let tag: View['tag'] = null;
    if (box) {
      if (box.range) outlines.push(outlineOf(box.range, 'selected'));
      else if (box.area) {
        outlines.push({
          x: box.area.x - scrollX,
          y: box.area.y - scrollY,
          width: box.area.width,
          height: box.area.height,
          kind: 'area',
        });
      } else if (box.target !== 'page') {
        for (const el of box.elements) if (el.isConnected) outlines.push(outlineOf(el, 'selected'));
      }
    } else if (mode === 'element' && hover?.isConnected) {
      const outline = outlineOf(hover, 'hover');
      outlines.push(outline);
      const component = componentFor(hover);
      const size = `${Math.round(outline.width)}×${Math.round(outline.height)}`;
      tag = {
        text: [labelOf(hover, mask()), component, size].filter(Boolean).join(' · '),
        x: Math.max(0, outline.x),
        y: outline.y > 24 ? outline.y - 22 : outline.y + outline.height + 4,
      };
    }
    set({ outlines, tag, pins: pins(), covers: covers() });
  }

  function covers(): View['covers'] {
    if (picking() !== 'element') return [];
    return [...document.querySelectorAll('iframe, frame')]
      .filter((frame) => !frameDocument(frame))
      .flatMap((element) => {
        const r = element.getBoundingClientRect();
        if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight) return [];
        return [{ element, x: r.x, y: r.y, width: r.width, height: r.height }];
      });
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

  function setMode(mode: PickMode) {
    if (mode === view.value.mode) return;
    set({ mode, repin: mode === 'idle' ? null : view.value.repin });
    hover = null;
    redraw();
    quietly({ type: 'overlay/mode', picking: mode !== 'idle' });
  }

  function onHover(element: Element | null) {
    if (view.value.box || element === hover) return;
    // A hover chosen with the arrow keys stays until the mouse leaves it.
    if (element && hoverChain.length && hover?.contains(element)) return;
    hover = element;
    hoverChain = [];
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
    waiting.set(shot, { elements, marks: elements.map(contentMark), range, area });
    conceal(true);
    void send({ type: 'shot/request', noteId: shot, which: 'pick' })
      .catch(() => undefined)
      .finally(() => {
        waiting.delete(shot);
        conceal(false);
      });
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

  const discard = (box: BoxState | null) => {
    if (box) quietly({ type: 'shot/discard', shot: box.picked.shot });
  };

  function openBox(next: Partial<BoxState> & Pick<BoxState, 'target' | 'elements'>) {
    discard(view.value.box);
    preview.clear();
    const only = next.target === 'element' ? next.elements[0] : undefined;
    const words = only && !isMasked(only, mask()) ? onlyText(only)?.nodeValue : undefined;
    const box: BoxState = {
      id: `${channel}-${++boxes}`,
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

  function onPick(element: Element, add: boolean) {
    const { box, repin } = view.value;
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

  /** The largest elements at least 60% inside the area, and their closest shared parent. */
  function elementsIn(area: Rect): { parent: Element | null; inside: Element[] } {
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
    hover?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    redraw();
  }

  function step(direction: 'up' | 'down') {
    const { box } = view.value;
    if (box) {
      if (box.target !== 'element') return;
      const current = box.elements[0];
      const next =
        direction === 'up' ? current && parentOf(current) : box.chain[box.chain.length - 1];
      if (!current || !next || next === document.documentElement) return;
      const chain = direction === 'up' ? [...box.chain, current] : box.chain.slice(0, -1);
      // Stepping to another box starts its trials afresh.
      discard(box);
      preview.clear();
      const { textEdit: _words, tried: _tried, ...draft } = box.draft;
      const picked = readNow([next]);
      const words = isMasked(next, mask()) ? undefined : onlyText(next)?.nodeValue;
      set({
        box: {
          ...box,
          draft,
          picked,
          elements: [next],
          places: [fingerprint(next, extraMasks)],
          current: currentValues(next),
          words: words ? cleanText(words, 2000) : undefined,
          chain,
        },
      });
      redraw();
      reportBox();
      return;
    }
    if (!hover) return;
    const next =
      direction === 'up'
        ? parentOf(hover)
        : (hoverChain.pop() ?? [...hover.children].find(shown) ?? null);
    if (!next || next === document.documentElement || next === document.body) return;
    if (direction === 'up') hoverChain.push(hover);
    hover = next;
    redraw();
  }

  // ---- Keys ----

  function onKey(event: KeyboardEvent, own: boolean): boolean {
    const { box, editor, held } = view.value;
    const mode = picking();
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

  function freeze(on: boolean) {
    set({ frozen: on });
    for (const animation of document.getAnimations()) {
      if (on) animation.pause();
      else animation.play();
    }
    if (on) toast('The page is frozen. Unfreeze it from the toolbar.');
    else set({ toast: null });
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
    const element = queryDeep(typing.selector)[0];
    if (element) openBox({ target: 'element', elements: [element], draft });
    else {
      openBox({
        target: 'page',
        elements: [],
        places: [],
        draft,
        message: 'The element you were writing about is not here now.',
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
    const pinned = box.elements[0];
    if (pinned) {
      note.attach = 'attached';
      found.set(note.id, { state: 'attached', element: pinned });
    }
    clearTimeout(typingTimer);
    set({ box: null, outlines: [], tag: null });
    reportBox();
    redraw();
    toast(`Saved N${note.number}`);
    void lookUp(note.id, note.places, box.picked.answers);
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
    set({ repin: noteId, openPin: null, box: null });
    setMode('element');
    toast('Click the right element.');
  }

  // ---- Pictures ----

  /** What a picture should outline now, or why there is nothing right to outline. */
  function shotRect(key: string, which: 'pick' | 'now'): Rect | string {
    const window_ = { x: 0, y: 0, width: innerWidth, height: innerHeight };
    let elements: Element[];
    if (which === 'pick') {
      const entry = waiting.get(key);
      if (!entry) return 'The element was not on the page any more.';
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
      const note = notes.find((n) => n.id === key);
      if (note?.target === 'page' || note?.target === 'site') return window_;
      const element = found.get(key)?.element;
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

  let revealTimer: number | undefined;

  /**
   * Makes our own parts see-through for a picture. Not `visibility`, which would take the
   * keyboard away from the note box.
   */
  function conceal(on: boolean) {
    clearTimeout(revealTimer);
    host?.style.setProperty('opacity', on ? '0' : '1', 'important');
    // Never stay unseen if the picture's reply is lost.
    if (on) revealTimer = window.setTimeout(() => conceal(false), 3000);
  }

  let stilled: Animation[] = [];

  /** Holds the page's own animations still while it is measured and pictured. */
  function still(on: boolean) {
    if (on) {
      stilled = document.getAnimations().filter((a) => a.playState === 'running');
      for (const animation of stilled) animation.pause();
    } else {
      for (const animation of stilled) if (!view.value.frozen) animation.play();
      stilled = [];
    }
  }

  async function measure(
    key: string,
    which: 'pick' | 'now',
    after: boolean,
  ): Promise<MeasureReply> {
    if (!after) {
      conceal(true);
      still(true);
      preview.compare(true);
      await painted();
    }
    const rect = shotRect(key, which);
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
            viewport: {
              width: zoomed?.width ?? innerWidth,
              height: zoomed?.height ?? innerHeight,
            },
            rect: shift(rect),
            hide: maskRects(extraMasks).slice(0, 2000).map(shift),
          };
    if (after || !reply.ok) {
      still(false);
      conceal(false);
      preview.compare(view.value.box?.before ?? false);
    }
    return reply;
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
    await painted();
    let result: OkReply = { ok: true };
    if (takeNow && at?.state === 'maybe') {
      // A picture of what may be another element would pass for proof of the change.
      const error = `N${note.number} may be in the wrong place, so no new picture was taken. Check its pin.`;
      toast(error);
      result = { ok: false, error };
    } else if (takeNow) {
      result = okReplySchema.parse(await send({ type: 'shot/request', noteId, which: 'now' }));
      if (!result.ok) toast(result.error ?? 'No new picture was taken.');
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
      return measure(message.noteId, message.which, message.type === 'shot/after');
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
    if (box.target === 'text') return `Text “${box.places[0]?.quote?.text ?? ''}”`;
    if (box.target === 'elements') return `${box.elements.length} elements`;
    return box.places[0]?.label ?? 'Element';
  }

  function boxPosition(box: BoxState): { left: number; top: number } {
    const first = box.elements[0];
    const rect = box.area
      ? new DOMRect(box.area.x - scrollX, box.area.y - scrollY, box.area.width, box.area.height)
      : box.range
        ? viewportRect(box.range)
        : first?.isConnected
          ? viewportRect(first)
          : null;
    const height = Math.min(380, innerHeight - 16);
    if (box.trying && innerWidth <= 700) return { left: 8, top: innerHeight };
    if (!rect || box.target === 'page') {
      return {
        left: Math.max(8, (innerWidth - BOX_WIDTH) / 2),
        top: Math.max(8, (innerHeight - height) / 3),
      };
    }
    const right = rect.right + 12;
    const left = rect.left - BOX_WIDTH - 12;
    const x =
      right + BOX_WIDTH <= innerWidth - 8
        ? right
        : left >= 8
          ? left
          : Math.min(rect.left, innerWidth - BOX_WIDTH - 8);
    const beside = x === right || x === left;
    const below = rect.bottom + 12;
    const y = beside ? rect.top : below + height <= innerHeight ? below : rect.top - height - 12;
    return { left: Math.max(8, x), top: Math.max(8, Math.min(y, innerHeight - height - 8)) };
  }

  function Toolbar() {
    const { mode, frozen, held } = view.value;
    const button = (text: string, label: string, pressed: boolean, act: () => void) => (
      <button
        type="button"
        aria-pressed={pressed}
        title={label}
        // Only the close button needs a name besides what it shows.
        aria-label={text === '×' ? label : undefined}
        onClick={(e) => e.isTrusted && act()}
      >
        {text}
      </button>
    );
    const unfreeze =
      frozen && button('Unfreeze', 'Let the page move again', false, () => freeze(false));
    if (mode === 'idle') {
      const keys = holdLabel(settings.hold, /Mac/.test(navigator.platform));
      return (
        <div class="panel toolbar" role="toolbar" aria-label="DOMNote">
          <span class="keys">
            {held ? (
              'Click to note. Let go to stop.'
            ) : (
              <>
                Hold {keys}
                <span class="more"> to pick</span>
              </>
            )}
          </span>
          {button('Keep picking', 'Pick without holding keys', false, () => setMode('element'))}
          {button('Page', 'Note the whole page', false, openPage)}
          {unfreeze}
          {button('×', 'Hide DOMNote on this page', false, () => unmount(true))}
        </div>
      );
    }
    return (
      <div class="panel toolbar" role="toolbar" aria-label="DOMNote">
        {button('Element', 'Note an element (E)', mode === 'element', () => setMode('element'))}
        {button('Text', 'Note selected words (T)', mode === 'text', () => setMode('text'))}
        {button('Area', 'Note an area (A)', mode === 'area', () => setMode('area'))}
        {button('Page', 'Note the whole page (P)', false, openPage)}
        {unfreeze}
        {button('Done', 'Stop picking (Esc)', false, () => {
          if (view.value.box && !boxIsBusy(view.value.box)) closeBox();
          setMode('idle');
        })}
        <span class="hint">{frozen ? 'Page frozen' : 'Hold Alt to use the page'}</span>
      </div>
    );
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
        <div class="panel toast" role="alert">
          DOMNote was updated. Reload this page to go on.
        </div>
      );
    }
    const { box, editor } = state;
    return (
      <>
        {state.outlines.map((o, i) => (
          <div
            key={`${i}-${o.kind}`}
            class={`outline ${o.kind}`}
            style={px({ left: o.x, top: o.y, width: o.width, height: o.height })}
          />
        ))}
        {state.tag && (
          <div class="tag" style={px({ left: state.tag.x, top: state.tag.y })}>
            {state.tag.text}
          </div>
        )}
        {state.covers.map((c, i) => (
          <button
            key={`cover-${i}`}
            type="button"
            class="cover"
            aria-label="Note this frame"
            style={px({ left: c.x, top: c.y, width: c.width, height: c.height })}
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
          open={state.openPin}
          setOpen={(openPin) => set({ openPin })}
          confirm={confirmPlace}
          repick={repick}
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
        <Toolbar />
        {box && (
          <NoteBox
            key={box.target}
            title={titleOf(box)}
            draft={box.draft}
            similar={box.target === 'element' ? (box.places[0]?.similar ?? 1) : 1}
            width={innerWidth}
            isPage={box.target === 'page'}
            canStep={box.target === 'element'}
            message={box.message}
            saving={box.saving}
            position={boxPosition(box)}
            change={change}
            save={() => void save()}
            cancel={closeBox}
            step={step}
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
          <div class="panel toast" role="status">
            {state.toast}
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
