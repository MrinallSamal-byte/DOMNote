// Everything a note remembers about an element. Input values are never read.

import { cleanHref, cleanText, collapse, cut, hideSecrets, stripInvisible } from '../core/clean';
import { routeKey } from '../core/project';
import type { Clue, Place } from '../core/schema';
import { emptySource, LIMITS } from '../core/schema';
import { allElements, DEEP, isOwn, isShadowRoot, parentOf, type Root, viewportRect } from './dom';
import { isMasked, maskSelector } from './mask';

const SKIP_TEXT = new Set(['script', 'style', 'noscript', 'textarea', 'select', 'template']);

/** Ids and classes made by tools change between builds, so they are not used. */
export function looksGenerated(token: string): boolean {
  if (/^(:r|«r|_r_|_R_|r:)/.test(token)) return true;
  if (/\d{4,}/.test(token)) return true;
  if (/[0-9a-f]{8}-[0-9a-f]{4}/i.test(token)) return true;
  if (/^(css|sc|jsx|emotion|styled)-[A-Za-z0-9]{4,}$/.test(token)) return true;
  // CSS module suffixes: a short run that mixes digits or cases.
  const suffix = /(?:__|___|_)([A-Za-z0-9-]{5,8})$/.exec(token)?.[1];
  if (suffix && /\d/.test(suffix) && /[A-Za-z]/.test(suffix)) return true;
  if (suffix && /[a-z][A-Z]|[A-Z]{2}[a-z]/.test(suffix) && token.includes('__')) return true;
  return /^[a-f0-9]{6,}$/i.test(token) && /\d/.test(token);
}

export const stableClasses = (classNames: string | Iterable<string>): string[] =>
  (typeof classNames === 'string' ? classNames.split(/\s+/) : [...classNames]).filter(
    (name) => name && !name.startsWith('domnote') && !looksGenerated(name),
  );

const classesOf = (el: Element) => stableClasses(el.classList);

// A value that looks private must not end up inside a selector.
const safeForSelector = (value: string) => value.length <= 80 && hideSecrets(value) === value;

const quoteAttr = (value: string) => `"${value.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\a ')}"`;

function simpleParts(el: Element): string[] {
  const tag = CSS.escape(el.localName);
  const parts: string[] = [];
  const id = el.getAttribute('id');
  if (id && !looksGenerated(id) && safeForSelector(id)) parts.push(`#${CSS.escape(id)}`);
  for (const attr of ['data-testid', 'data-test', 'data-cy']) {
    const value = el.getAttribute(attr);
    if (value && safeForSelector(value)) parts.push(`[${attr}=${quoteAttr(value)}]`);
  }
  for (const attr of ['name', 'aria-label']) {
    const value = el.getAttribute(attr);
    if (value && safeForSelector(value)) parts.push(`${tag}[${attr}=${quoteAttr(value)}]`);
  }
  const classes = classesOf(el).filter(safeForSelector).slice(0, 3);
  if (classes.length) parts.push(tag + classes.map((c) => `.${CSS.escape(c)}`).join(''));
  return parts;
}

function positioned(el: Element): string {
  const tag = CSS.escape(el.localName);
  const siblings = el.parentNode
    ? [...el.parentNode.children].filter((s) => s.localName === el.localName)
    : [el];
  return siblings.length > 1 ? `${tag}:nth-of-type(${siblings.indexOf(el) + 1})` : tag;
}

function count(root: Root, selector: string): number {
  try {
    return root.querySelectorAll(selector).length;
  } catch {
    return 0;
  }
}

/** The shortest selector found that matches this element only, inside its own root. */
function localSelector(el: Element, root: Root): string {
  for (const part of simpleParts(el)) if (count(root, part) === 1) return part;
  let path = positioned(el);
  let current = el;
  while (count(root, path) !== 1) {
    const parent = current.parentElement;
    if (!parent) break;
    const anchor = simpleParts(parent).find((part) => count(root, part) === 1);
    if (anchor) {
      const anchored = `${anchor} > ${path}`;
      if (count(root, anchored) === 1) return anchored;
    }
    path = `${positioned(parent)} > ${path}`;
    current = parent;
  }
  return path;
}

export function selectorFor(el: Element): string {
  const root = el.getRootNode() as Root;
  const local = localSelector(el, root);
  const host = hostOf(el);
  return host ? `${selectorFor(host)}${DEEP}${local}` : local;
}

/** The element that holds this one's shadow root or frame. */
function hostOf(el: Element): Element | null {
  const root = el.getRootNode();
  if (isShadowRoot(root)) return root.host;
  try {
    return el.ownerDocument.defaultView?.frameElement ?? null;
  } catch {
    return null;
  }
}

/** Text a person could read in the element, without field contents or hidden parts. */
export function visibleText(el: Element, mask: string, max = 600): string {
  let out = '';
  const walk = (node: Node) => {
    if (out.length > max) return;
    if (node.nodeType === 3) {
      out += node.nodeValue ?? '';
      return;
    }
    if (node.nodeType === 1) {
      const child = node as Element;
      if (SKIP_TEXT.has(child.localName) || isOwn(child) || child.matches(mask)) return;
      if (child.localName === 'br') out += ' ';
    }
    for (const child of node.childNodes) walk(child);
    // Blocks and list items do not run into each other.
    if (
      node.nodeType === 1 &&
      /^(div|p|li|h[1-6]|tr|td|th|section|article)$/.test((node as Element).localName)
    ) {
      out += ' ';
    }
  };
  if (!isMasked(el, mask)) {
    walk(el);
    if (el.shadowRoot) walk(el.shadowRoot);
  }
  return out;
}

export const textOf = (el: Element, mask: string): string =>
  cleanText(visibleText(el, mask), LIMITS.text);

/** Up to 40 characters on each side, from the text around the element. */
export function around(el: Element, mask: string): { before: string; after: string } {
  const body = el.ownerDocument.body;
  const usable = (node: Node) => {
    const parent = node.parentElement;
    return (
      !!parent && !SKIP_TEXT.has(parent.localName) && !isOwn(parent) && !isMasked(parent, mask)
    );
  };
  const gather = (step: 'previousNode' | 'nextNode') => {
    if (!body.contains(el)) return '';
    const walker = el.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    // Start at the element: going forwards, skip everything inside it.
    let start: Node = el;
    if (step === 'nextNode') while (start.lastChild) start = start.lastChild;
    walker.currentNode = start;
    let text = '';
    for (let i = 0; i < 200 && collapse(text).length < 60; i++) {
      const node = walker[step]();
      if (!node) break;
      if (!usable(node)) continue;
      const value = ` ${node.nodeValue ?? ''} `;
      text = step === 'previousNode' ? value + text : text + value;
    }
    return collapse(hideSecrets(stripInvisible(text)));
  };
  const before = gather('previousNode');
  return { before: before.slice(-40), after: cut(gather('nextNode'), 40) };
}

const KEPT_ATTRS =
  /^(id|class|name|type|role|alt|title|placeholder|href|src|for|aria-[a-z]+|data-testid|data-test|data-cy)$/;

export function cleanAttr(name: string, value: string): string {
  if (name === 'href' || name === 'src') return cleanHref(value);
  return cleanText(value, name === 'class' ? 500 : 200);
}

export function attributesOf(el: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { name, value } of el.attributes) {
    if (!KEPT_ATTRS.test(name) || value === '') continue;
    const clean = cleanAttr(name, value);
    if (clean) out[name] = clean;
  }
  return out;
}

/** Opening tag, a little of what is inside, closing tag. Built here, never from outerHTML. */
export function htmlOf(el: Element, mask: string, max = LIMITS.html): string {
  const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let out = '';
  const walk = (node: Element) => {
    if (out.length >= max || isOwn(node)) return;
    const tag = node.localName;
    const masked = node.matches(mask);
    const attrs = masked
      ? ''
      : Object.entries(attributesOf(node))
          .map(([k, v]) => ` ${k}="${escapeText(v).replace(/"/g, '&quot;')}"`)
          .join('');
    out += `<${tag}${attrs}>`;
    if (/^(area|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/.test(tag)) return;
    if (masked) out += '[hidden]';
    else if (!SKIP_TEXT.has(tag) && tag !== 'svg') {
      for (const child of node.childNodes) {
        if (out.length >= max) break;
        if (child.nodeType === 3) out += escapeText(cleanText(child.nodeValue ?? '', 200));
        else if (child.nodeType === 1) walk(child as Element);
      }
    }
    out += `</${tag}>`;
  };
  if (isMasked(el, mask)) return `<${el.localName}>[hidden]</${el.localName}>`;
  walk(el);
  return cut(out, max);
}

const STYLE_DEFAULTS: Record<string, string[]> = {
  display: [],
  position: ['static'],
  'font-family': [],
  'font-size': [],
  'font-weight': ['400'],
  'line-height': ['normal'],
  color: [],
  'background-color': ['rgba(0, 0, 0, 0)', 'transparent'],
  padding: ['0px'],
  margin: ['0px'],
  gap: ['normal', 'normal normal'],
  border: [],
  'border-radius': ['0px'],
  width: ['auto'],
  height: ['auto'],
};

export function stylesOf(el: Element): Record<string, string> {
  const computed = el.ownerDocument.defaultView?.getComputedStyle(el);
  const out: Record<string, string> = {};
  if (!computed) return out;
  for (const [name, defaults] of Object.entries(STYLE_DEFAULTS)) {
    const value = computed.getPropertyValue(name);
    if (!value || defaults.includes(value)) continue;
    if (name === 'border' && /^0px|\bnone\b/.test(value)) continue;
    out[name] = cut(value, 200);
  }
  return out;
}

export function roleOf(el: Element): string | undefined {
  const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0];
  if (explicit) return cut(explicit, 60);
  const tag = el.localName;
  if (tag === 'button' || tag === 'summary') return 'button';
  if (tag === 'a' && el.hasAttribute('href')) return 'link';
  if (/^h[1-6]$/.test(tag)) return 'heading';
  if (tag === 'img') return 'img';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'select') return 'combobox';
  if (tag === 'nav') return 'navigation';
  if (tag === 'li') return 'listitem';
  if (tag === 'table') return 'table';
  if (tag === 'dialog') return 'dialog';
  if (tag === 'input') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
    if (type === 'checkbox' || type === 'radio') return type;
    if (type === 'hidden') return undefined;
    return 'textbox';
  }
  return undefined;
}

/** The accessible name, as far as it can be had without reading any value. */
export function nameOf(el: Element, mask: string): string | undefined {
  if (isMasked(el, mask) && !el.matches('input,select,textarea')) return undefined;
  const clean = (value: string | null | undefined) =>
    value ? cleanText(value, LIMITS.text) || undefined : undefined;
  const labelledBy = el
    .getAttribute('aria-labelledby')
    ?.split(/\s+/)
    .map((id) => (el.getRootNode() as Root).querySelector(`#${CSS.escape(id)}`))
    .map((node) => (node ? textOf(node, mask) : ''))
    .join(' ')
    .trim();
  const field = el.matches('input,select,textarea')
    ? (el as HTMLInputElement).labels?.[0]
    : undefined;
  const fromText = /^(button|link|heading)$/.test(roleOf(el) ?? '') ? textOf(el, mask) : '';
  return (
    clean(el.getAttribute('aria-label')) ??
    clean(labelledBy) ??
    clean(field ? visibleText(field, mask) : undefined) ??
    clean(el.getAttribute('alt')) ??
    clean(fromText) ??
    clean(el.getAttribute('title')) ??
    clean(el.getAttribute('placeholder'))
  );
}

/**
 * A box without a heading, named by what is in it: its first words, one part from the other,
 * or else its picture. Left alone, the words of neighbours would run into each other.
 */
function partsOf(el: Element, mask: string): string | undefined {
  if (el.childElementCount < 2) return undefined;
  const parts: string[] = [];
  for (const child of el.children) {
    const text = child.localName === 'svg' ? '' : textOf(child, mask);
    if (/[\p{L}\p{N}]/u.test(text)) parts.push(text);
    if (parts.length === 3) break;
  }
  if (parts.length) return parts.join(' · ');
  const picture = el.querySelector('img[alt]:not([alt=""])');
  return picture ? nameOf(picture, mask) : undefined;
}

const KIND_WORDS: Record<string, string> = {
  a: 'link',
  button: 'button',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
  img: 'image',
  svg: 'icon',
  input: 'field',
  textarea: 'text box',
  select: 'dropdown',
  p: 'paragraph',
  li: 'list item',
  strong: 'text',
  em: 'text',
  b: 'text',
  i: 'text',
  small: 'text',
  picture: 'image',
  figure: 'figure',
  ul: 'list',
  ol: 'list',
  nav: 'navigation',
  header: 'header',
  footer: 'footer',
  section: 'section',
  table: 'table',
  form: 'form',
  label: 'label',
  span: 'text',
  div: 'block',
  dialog: 'dialog',
  iframe: 'frame',
  article: 'card',
  aside: 'side panel',
  main: 'main area',
  canvas: 'canvas',
  video: 'video',
};

const UTILITY =
  /^(flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|static|container|wrapper|inner|outer|row|col|cols|group|peer|isolate|truncate|uppercase|italic|underline|antialiased|transition|transform|border|rounded|shadow|visible|contents|table|prose|box|div|wrap)$/;

/** A plain word out of an element's class names, such as "Hero" or "Price list". */
export function classWord(el: Element): string {
  for (const name of classesOf(el)) {
    if (!/^[A-Za-z]+([-_]{1,2}[A-Za-z]+){0,2}$/.test(name) || name.length < 3) continue;
    // Utility classes say how it looks, not what it is.
    if (
      UTILITY.test(name) ||
      /^(is|has|js|w|h|m|p|text|bg|font|items|justify|self|space|gap|overflow|object|cursor|select|pointer|sr|not|min|max|z|top|left|right|bottom|inset|leading|tracking|whitespace|break|align|content|place|order|origin|ease|duration|delay|animate|scroll|snap|touch|will|ring|outline|divide|fill|stroke|from|via|to|flex|grid|col|row|inline)[-_]/.test(
        name,
      )
    ) {
      continue;
    }
    const words = name
      .replace(/[-_]+/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase();
    return cut((words[0]?.toUpperCase() ?? '') + words.slice(1), 24);
  }
  return '';
}

/** The same tag draws a tiny sign and a picture as wide as the page. */
export const isDrawing = (el: Element): boolean =>
  el.localName === 'svg' && Math.max(el.clientWidth, el.clientHeight) > 72;

export function labelOf(el: Element, mask: string): string {
  const kind = isDrawing(el) ? 'drawing' : (KIND_WORDS[el.localName] ?? el.localName);
  // A box of many things is best named by its heading.
  const heading = el.children.length > 1 ? el.querySelector('h1,h2,h3,h4,h5,h6') : null;
  const name =
    nameOf(el, mask) ??
    (heading ? textOf(heading, mask) : (partsOf(el, mask) ?? textOf(el, mask) ?? ''));
  if (!name) return kind;
  const short = name.length > 40 ? `${cut(name, 39)}…` : name;
  return `"${short}" ${kind}`;
}

/** What two look-alikes share: tag, classes, and the shape of the two levels above. */
export function shapeKey(el: Element): string {
  const shape = (e: Element | null) => (e ? `${e.localName}.${classesOf(e).sort().join('.')}` : '');
  return `${shape(el)}<${shape(el.parentElement)}<${el.parentElement?.parentElement?.localName ?? ''}`;
}

/** Look-alikes in the same root, at most 200, and where this one stands among them. */
export function similarTo(el: Element): { all: Element[]; index: number } {
  const root = el.getRootNode() as Root;
  const key = shapeKey(el);
  const all: Element[] = [];
  for (const other of root.querySelectorAll(CSS.escape(el.localName))) {
    if (other === el || shapeKey(other) === key) all.push(other);
    if (all.length >= 200 && all.includes(el)) break;
  }
  return { all: all.slice(0, 200), index: Math.min(all.indexOf(el) + 1, 200) || 1 };
}

export function ancestorPath(el: Element): string[] {
  const out: string[] = [];
  for (let e = parentOf(el); e && out.length < 20; e = parentOf(e)) {
    if (e.localName === 'html') break;
    const first = classesOf(e)[0];
    out.unshift(cut(first ? `${e.localName}.${first}` : e.localName, 120));
  }
  return out;
}

function headingAbove(el: Element, mask: string): string | undefined {
  const headings = [...el.ownerDocument.querySelectorAll('h1,h2,h3,h4,h5,h6')];
  let found: Element | undefined;
  for (const heading of headings) {
    if (heading === el) continue;
    if (heading.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) found = heading;
    else break;
  }
  return found ? textOf(found, mask) || undefined : undefined;
}

export function cluesFor(el: Element, mask: string): Clue[] {
  const doc = el.ownerDocument;
  const root = el.getRootNode() as Root;
  const clues: Clue[] = [];
  const add = (kind: string, value: string | undefined, unique: boolean) => {
    if (value) clues.push({ kind, value: cut(value, LIMITS.short), unique });
  };
  const only = (selector: string) => count(root, selector) === 1;
  const attr = (name: string) => el.getAttribute(name);

  const text = textOf(el, mask);
  if (text.length >= 3 && text.length <= 80) {
    const page = cleanText(visibleText(doc.body, mask, 200_000), 200_000);
    add('visible text', text, page.indexOf(text) === page.lastIndexOf(text));
  }
  const id = attr('id');
  if (id && !looksGenerated(id)) add('id', cleanAttr('id', id), only(`#${CSS.escape(id)}`));
  for (const name of ['data-testid', 'data-test', 'data-cy', 'aria-label', 'placeholder', 'alt']) {
    const value = attr(name);
    if (value) add(name, cleanAttr(name, value), only(`[${name}=${quoteAttr(value)}]`));
  }
  const src = attr('src');
  if (el.localName === 'img' && src && !src.startsWith('data:')) {
    const file = cleanHref(src).split('?')[0]?.split('/').pop();
    add(
      'image file',
      file,
      !!file &&
        allElements([root], 'img').filter((i) => i.getAttribute('src') === src).length === 1,
    );
  }
  const href = attr('href');
  if (href) add('link target', cleanHref(href), only(`[href=${quoteAttr(href)}]`));
  for (const name of classesOf(el)
    .filter((c) => /^[a-z]+([-_]{1,2}[a-z]+)+$/i.test(c))
    .slice(0, 3)) {
    add('class', name, only(`.${CSS.escape(name)}`));
  }
  add('heading above it', headingAbove(el, mask), false);
  const view = doc.defaultView ?? window;
  const { protocol, pathname, href: address } = view.location;
  add('page path', protocol === 'file:' ? routeKey(address) : cleanHref(pathname), false);
  return clues.slice(0, 24);
}

/** The description of one element. The source lines are looked up afterwards. */
export function fingerprint(el: Element, extraMasks: readonly string[] = []): Place {
  const mask = maskSelector(extraMasks);
  const masked = isMasked(el, mask);
  const similar = similarTo(el);
  const rect = viewportRect(el);
  const role = roleOf(el);
  const name = nameOf(el, mask);
  const { before, after } = around(el, mask);
  return {
    label: cut(labelOf(el, mask), LIMITS.short),
    tag: cut(el.localName, 60),
    selector: cut(selectorFor(el), 1000),
    path: ancestorPath(el),
    attrs: masked ? {} : attributesOf(el),
    ...(role ? { role } : {}),
    ...(name ? { name } : {}),
    text: textOf(el, mask),
    before,
    after,
    html: htmlOf(el, mask),
    styles: stylesOf(el),
    rect: {
      x: rect.x + window.scrollX,
      y: rect.y + window.scrollY,
      width: rect.width,
      height: rect.height,
    },
    index: similar.index,
    similar: Math.max(similar.all.length, 1),
    source: { ...emptySource(), clues: cluesFor(el, mask) },
  };
}
