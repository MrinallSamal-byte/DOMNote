// What must never be readable in a picture or copied into a note.

import { allElements, allRoots, parentOf, viewportRect } from './dom';

const ALWAYS = [
  'input[type="password" i]',
  '[autocomplete*="password" i]',
  '[autocomplete*="cc-" i]',
  '[autocomplete*="one-time-code" i]',
  '[data-domnote-mask]',
  'input[name*="password" i]',
  'input[name*="card" i]',
  'input[name*="cvc" i]',
  'input[name*="cvv" i]',
  'input[id*="cvc" i]',
  'input[id*="cvv" i]',
  // Payment forms in frames of other sites cannot be read, so the whole frame is covered.
  'iframe[src*="stripe.com" i]',
  'iframe[name^="__privateStripe"]',
  'iframe[src*="paypal.com" i]',
  'iframe[src*="braintree" i]',
  'iframe[src*="adyen" i]',
];

function validSelectors(extra: readonly string[]): string[] {
  return extra.filter((selector) => {
    try {
      document.createDocumentFragment().querySelector(selector);
      return selector.trim() !== '';
    } catch {
      return false;
    }
  });
}

export const maskSelector = (extra: readonly string[] = []): string =>
  [...ALWAYS, ...validSelectors(extra)].join(',');

/** True for an element that is hidden itself or sits inside something hidden. */
export function isMasked(element: Element, selector: string): boolean {
  for (let el: Element | null = element; el; el = parentOf(el)) {
    if (el.matches(selector)) return true;
  }
  return false;
}

export function maskRects(extra: readonly string[] = []): DOMRect[] {
  return allElements(allRoots(), maskSelector(extra))
    .map(viewportRect)
    .filter((r) => r.width > 0 && r.height > 0);
}
