// Editing words "in place". A box in the overlay sits over the element with the same type, so
// the page itself is never changed and a React page cannot be upset by it.

const INLINE = /^(b|i|em|strong|span|br|small|mark|u|s|sup|sub|code)$/;

export function editableText(element: Element): string | null {
  if (element.matches('input,textarea,select,[contenteditable]')) return null;
  for (const child of element.querySelectorAll('*')) {
    if (!INLINE.test(child.localName)) return null;
  }
  const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text && text.length <= 2000 ? text : null;
}

const COPIED = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-transform',
  'color',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
];

/** The element's type and colours, with a solid background found on it or above it. */
export function editorStyle(element: Element): Record<string, string> {
  const view = element.ownerDocument.defaultView ?? window;
  const computed = view.getComputedStyle(element);
  const style: Record<string, string> = {};
  for (const name of COPIED) style[name] = computed.getPropertyValue(name);
  let background = '#ffffff';
  for (let e: Element | null = element; e; e = e.parentElement) {
    const colour = view.getComputedStyle(e).backgroundColor;
    if (colour && colour !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(colour)) {
      background = colour;
      break;
    }
  }
  style['background-color'] = background;
  return style;
}
