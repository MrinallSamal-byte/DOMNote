// Walking a page, including open shadow roots and same-origin frames.

export const HOST_TAG = 'domnote-overlay';
export const DEEP = ' >>> ';

export type Root = Document | ShadowRoot;

export const isElement = (node: unknown): node is Element =>
  !!node && (node as Node).nodeType === 1;

// `instanceof` fails for nodes that come from a frame, so the shape is checked instead.
export const isShadowRoot = (node: Node): node is ShadowRoot =>
  node.nodeType === 11 && 'host' in node;

export const isOwn = (node: unknown): boolean => isElement(node) && node.localName === HOST_TAG;

/** Closed roots are reachable from a content script through `chrome.dom`. */
export function shadowOf(element: Element): ShadowRoot | null {
  if (element.shadowRoot) return element.shadowRoot;
  try {
    return globalThis.chrome?.dom?.openOrClosedShadowRoot(element as HTMLElement) ?? null;
  } catch {
    return null;
  }
}

export function frameDocument(element: Element): Document | null {
  if (element.localName !== 'iframe' && element.localName !== 'frame') return null;
  try {
    return (element as HTMLIFrameElement).contentDocument;
  } catch {
    return null;
  }
}

const inner = (element: Element): Root | null => shadowOf(element) ?? frameDocument(element);

/** The document and every shadow root and same-origin frame below it. */
export function allRoots(start: Root = document): Root[] {
  const roots: Root[] = [start];
  for (const element of start.querySelectorAll('*')) {
    if (isOwn(element)) continue;
    const below = inner(element);
    if (below) roots.push(...allRoots(below));
  }
  return roots;
}

export const allElements = (roots: Root[], selector: string): Element[] =>
  roots.flatMap((root) => [...root.querySelectorAll(selector)]).filter((el) => !isOwn(el));

/** The parent, stepping out of shadow roots and frames. */
export function parentOf(element: Element): Element | null {
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  if (isShadowRoot(root)) return root.host;
  try {
    return element.ownerDocument.defaultView?.frameElement ?? null;
  } catch {
    return null;
  }
}

/** Matches of a selector whose parts, joined by ` >>> `, cross shadow roots and frames. */
export function queryDeep(selector: string, start: Root = document): Element[] {
  const parts = selector.split(DEEP);
  let root: Root | null = start;
  try {
    for (let i = 0; i < parts.length - 1; i++) {
      const host: Element | null = root.querySelector(parts[i] ?? '');
      root = host ? inner(host) : null;
      if (!root) return [];
    }
    return [...root.querySelectorAll(parts[parts.length - 1] ?? '')].filter((el) => !isOwn(el));
  } catch {
    // A selector from an imported file may not parse.
    return [];
  }
}

/** The box in the top window's coordinates, adding the offsets of any frames. */
export function viewportRect(target: Element | Range): DOMRect {
  const rect = target.getBoundingClientRect();
  let { x, y, width, height } = rect;
  const node = 'startContainer' in target ? target.startContainer : target;
  let view: Window | null = node.ownerDocument?.defaultView ?? null;
  try {
    while (view && view !== window && view.frameElement) {
      const frame = view.frameElement as HTMLElement;
      const box = frame.getBoundingClientRect();
      // A frame can be drawn smaller or larger than it is laid out.
      const sx = frame.offsetWidth ? box.width / frame.offsetWidth : 1;
      const sy = frame.offsetHeight ? box.height / frame.offsetHeight : 1;
      x = box.x + (frame.clientLeft + x) * sx;
      y = box.y + (frame.clientTop + y) * sy;
      width *= sx;
      height *= sy;
      view = frame.ownerDocument.defaultView;
    }
  } catch {
    // A frame that stopped being same-origin: keep what we have.
  }
  return new DOMRect(x, y, width, height);
}

/** The deepest element an event happened on, through open shadow roots. */
export function deepTarget(event: Event): Element | null {
  for (const node of event.composedPath()) if (isElement(node)) return node;
  return null;
}
