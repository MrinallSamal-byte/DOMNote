// Do pins stay on the right element when the page changes? Each case notes an element, changes
// a fresh copy of the page, and asks where the note belongs now. A wrong "attached" is a fail.
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { HTML, lib } from './harness';

const targets: [page: string, selector: string][] = [
  ['index.html', '#headline'],
  ['index.html', '[data-testid="intro"]'],
  ['index.html', '.cta-link'],
  ['index.html', '.cards article:nth-of-type(2) h2'],
  ['index.html', '.cards article:nth-of-type(2) .buy'],
  ['index.html', '.cards article:nth-of-type(3) .price'],
  ['products.html', '[data-testid="product-3"] .add'],
  ['products.html', '[data-testid="product-4"] h2'],
  ['products.html', 'input[type="search"]'],
  ['products.html', 'img'],
  ['cart.html', 'tbody tr:nth-of-type(2) td:nth-of-type(1)'],
  ['cart.html', '.total'],
];

const changes = [
  'nothing',
  'classes renamed',
  'moved to another parent',
  'wrapped in a new box',
  'text slightly edited',
  'sibling added before',
  'component drawn again',
  'siblings reordered',
  'element deleted',
  'its twin takes its place',
] as const;
type Change = (typeof changes)[number];

/** Changes the page. The element that is now "the noted one" is left in `window.expected`. */
async function apply(page: Page, change: Change): Promise<'skip' | 'present' | 'gone'> {
  return page.evaluate((what) => {
    const w = window as unknown as { expected: Element | null };
    const el = w.expected;
    if (!el?.parentElement) return 'skip';
    const item = el.closest('article, li, tr') ?? el;
    if (what === 'classes renamed') {
      for (const node of document.body.querySelectorAll('[class]')) {
        node.setAttribute('class', [...node.classList].map((c) => `${c}-v2`).join(' '));
      }
    } else if (what === 'moved to another parent') {
      const box = document.createElement('div');
      document.body.append(box);
      box.append(el);
    } else if (what === 'wrapped in a new box') {
      const box = document.createElement('div');
      box.className = 'wrapper';
      el.before(box);
      box.append(el);
    } else if (what === 'text slightly edited') {
      const text = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent?.trim());
      if (!text) return 'skip';
      text.textContent = `${text.textContent}s now`;
    } else if (what === 'sibling added before') {
      const added = item.cloneNode(true) as Element;
      for (const node of [added, ...added.querySelectorAll('*')]) {
        node.removeAttribute('id');
        node.removeAttribute('data-testid');
        for (const child of node.childNodes) {
          if (child.nodeType === 3 && child.textContent?.trim()) child.textContent = 'Brand new';
        }
        for (const name of ['placeholder', 'aria-label', 'alt', 'href', 'src']) {
          if (node.hasAttribute(name)) node.setAttribute(name, 'brand-new');
        }
      }
      item.before(added);
    } else if (what === 'component drawn again') {
      const root = el.closest('main') as Element;
      const path: number[] = [];
      for (let node: Element = el; node !== root; node = node.parentElement as Element) {
        path.unshift([...(node.parentElement as Element).children].indexOf(node));
      }
      const copy = root.cloneNode(true) as Element;
      root.replaceWith(copy);
      w.expected = path.reduce((node, i) => node.children[i] as Element, copy);
    } else if (what === 'siblings reordered') {
      const parent = item.parentElement as Element;
      if (parent.children.length < 2 || (item === el && !el.matches('li,tr,article')))
        return 'skip';
      parent.append(...[...parent.children].reverse());
    } else if (what === 'element deleted') {
      el.remove();
      return 'gone';
    } else if (what === 'its twin takes its place') {
      // Only meaningful when there are look-alikes: remove the noted one with its whole item.
      const twins = item.parentElement?.querySelectorAll(`:scope > ${item.localName}`).length ?? 0;
      if (item === el || twins < 2) return 'skip';
      item.remove();
      return 'gone';
    }
    return 'present';
  }, change);
}

test('pins stay attached, and never to the wrong element', async ({ page }) => {
  test.setTimeout(180_000);
  const table = new Map<
    Change,
    Record<'right' | 'maybe' | 'lost' | 'WRONG' | 'maybeOther' | 'goneOk', number>
  >();
  const wrong: string[] = [];
  let cases = 0;
  let present = 0;
  let found = 0;
  for (const [file, selector] of targets) {
    for (const change of changes) {
      await page.goto(`${HTML}/${file}`);
      await page.addScriptTag({ content: await lib() });
      await page.evaluate((sel) => {
        const w = window as unknown as {
          expected: Element | null;
          note: unknown;
          DN: { fingerprint: (el: Element) => unknown };
        };
        w.expected = document.querySelector(sel);
        if (!w.expected) throw new Error(`no element ${sel}`);
        w.note = { id: 'n', target: 'element', places: [w.DN.fingerprint(w.expected)] };
      }, selector);
      const after = await apply(page, change);
      if (after === 'skip') continue;
      const result = await page.evaluate((gone) => {
        // biome-ignore lint/suspicious/noExplicitAny: the bundle's global
        const w = window as any;
        const answer = w.DN.createAttacher([])(w.note);
        return { state: answer.state as string, same: !gone && answer.element === w.expected };
      }, after === 'gone');
      cases++;
      const row = table.get(change) ?? {
        right: 0,
        maybe: 0,
        lost: 0,
        WRONG: 0,
        maybeOther: 0,
        goneOk: 0,
      };
      table.set(change, row);
      if (result.state === 'attached' && !result.same) {
        row.WRONG++;
        wrong.push(`${file} ${selector}: ${change}`);
      } else if (after === 'gone') {
        if (result.state === 'maybe') row.maybeOther++;
        else row.goneOk++;
      } else {
        present++;
        if (result.state === 'attached') row.right++;
        else if (result.state === 'maybe' && result.same) row.maybe++;
        else if (result.state === 'maybe') row.maybeOther++;
        else row.lost++;
        if (result.state !== 'lost' && result.same) found++;
      }
    }
  }
  console.table(Object.fromEntries(table));
  console.log(
    `${cases} cases. Element still there: ${present}, found as attached or maybe: ${found} (${Math.round((100 * found) / present)}%). Wrong pins: ${wrong.length}.`,
  );
  expect(cases).toBeGreaterThanOrEqual(40);
  expect(wrong).toEqual([]);
  expect(found / present).toBeGreaterThanOrEqual(0.85);
});
