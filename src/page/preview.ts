// Tries values on the page so that the user sees them before writing them down. It only ever
// touches inline styles and the words of a text node, and puts back exactly what it found.
// What the page itself changes meanwhile is left alone.

import type { StyleChange, StyleProperty } from '../core/schema';

export const LONGHANDS: Record<StyleProperty, string[]> = {
  'font-size': ['font-size'],
  color: ['color'],
  'background-color': ['background-color'],
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
  margin: ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'],
  width: ['width'],
  height: ['height'],
};

/** Any colour the browser knows as `#010203`, or as `rgba(...)` when it is see-through. */
export function asHex(colour: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || !colour) return colour;
  context.fillStyle = colour;
  context.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data;
  if (a < 255) return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 100) / 100})`;
  return `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

/** What each thing that can be tried is now. */
export function currentValues(element: Element): Record<StyleProperty, string> {
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  const read = (name: string) => style?.getPropertyValue(name) ?? '';
  // As short as CSS itself would write it.
  const box = (name: 'padding' | 'margin') => {
    const [top = '', right = '', bottom = '', left = ''] = LONGHANDS[name].map(read);
    if (top !== bottom || right !== left) return `${top} ${right} ${bottom} ${left}`;
    return top === right ? top : `${top} ${right}`;
  };
  const rect = element.getBoundingClientRect();
  return {
    'font-size': read('font-size'),
    color: asHex(read('color')),
    'background-color': asHex(read('background-color')),
    padding: box('padding'),
    margin: box('margin'),
    width: `${Math.round(rect.width)}px`,
    height: `${Math.round(rect.height)}px`,
  };
}

/** The one piece of text an element shows, when there is just one. */
export function onlyText(element: Element): Text | null {
  if (element.matches('input,textarea,select,[contenteditable]')) return null;
  const nodes = [...element.childNodes].filter((n) => n.nodeType !== 8);
  const [node] = nodes;
  return nodes.length === 1 && node?.nodeType === 3 && node.nodeValue?.trim()
    ? (node as Text)
    : null;
}

type Saved = { value: string; priority: string; set: string };
type Target = {
  element: HTMLElement;
  hadStyle: boolean;
  styles: Map<string, Saved>;
  text?: { node: Text; value: string; set: string } | undefined;
};

export function createPreview() {
  let targets: Target[] = [];
  let changes: StyleChange[] = [];
  let text: string | undefined;
  let showing = true;

  const targetFor = (element: Element): Target => ({
    element: element as HTMLElement,
    hadStyle: element.hasAttribute('style'),
    styles: new Map(),
  });

  /** Puts back what was there, unless the page has changed it since. */
  function remove() {
    for (const target of targets) {
      const { style } = target.element;
      for (const [name, saved] of target.styles) {
        if (style.getPropertyValue(name) !== saved.set) continue;
        if (saved.value) style.setProperty(name, saved.value, saved.priority);
        else style.removeProperty(name);
      }
      target.styles.clear();
      if (!target.hadStyle && target.element.getAttribute('style') === '') {
        target.element.removeAttribute('style');
      }
      const words = target.text;
      if (words && words.node.nodeValue === words.set) words.node.nodeValue = words.value;
      target.text = undefined;
    }
  }

  function put() {
    for (const target of targets) {
      const { style } = target.element;
      for (const change of changes) {
        for (const name of LONGHANDS[change.property]) {
          const saved = {
            value: style.getPropertyValue(name),
            priority: style.getPropertyPriority(name),
          };
          style.setProperty(name, change.to, 'important');
          // Read back: the browser may write the same value in other words.
          target.styles.set(name, { ...saved, set: style.getPropertyValue(name) });
        }
      }
    }
    const first = targets[0];
    const node = first && text !== undefined ? onlyText(first.element) : null;
    if (first && node && text !== undefined) {
      const value = node.nodeValue ?? '';
      node.nodeValue = text;
      first.text = { node, value, set: text };
    }
  }

  function apply() {
    remove();
    if (showing) put();
  }

  return {
    /** True while the page differs from what its own code made. */
    active: () => showing && targets.length > 0 && (changes.length > 0 || text !== undefined),
    /** The first element gets the text too; look-alikes get the styles. */
    show(elements: Element[], next: StyleChange[], words: string | undefined) {
      remove();
      targets = elements.filter((el) => el.isConnected && 'style' in el).map(targetFor);
      changes = next;
      text = words;
      showing = true;
      apply();
    },
    /** Before and after. */
    compare(before: boolean) {
      showing = !before;
      apply();
    },
    clear() {
      remove();
      targets = [];
      changes = [];
      text = undefined;
      showing = true;
    },
  };
}
