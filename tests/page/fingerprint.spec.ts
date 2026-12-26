import { expect, test } from '@playwright/test';
import { HOSTILE, HTML, lib, NEXT, REACT18, VITE } from './harness';

const pages = [
  `${HTML}/index.html`,
  `${HTML}/products.html`,
  `${HTML}/cart.html`,
  `${HTML}/checkout.html`,
  `${HTML}/large.html`,
  `${HOSTILE}/index.html`,
  `${VITE}/`,
  `${NEXT}/`,
  `${REACT18}/`,
];

for (const url of pages) {
  test(`the selector finds exactly one element: ${url}`, async ({ page }) => {
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.addScriptTag({ content: await lib() });
    const result = await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: the bundle's global
      const DN = (window as any).DN;
      const all: Element[] = [...document.body.querySelectorAll('*')].filter(
        (el) => !['SCRIPT', 'STYLE', 'NEXTJS-PORTAL'].includes(el.tagName),
      );
      for (const el of [...all])
        if (el.shadowRoot) all.push(...el.shadowRoot.querySelectorAll('*'));
      let seed = 11;
      const random = () => {
        seed = (seed * 48271) % 2147483647;
        return seed / 2147483647;
      };
      const chosen =
        all.length <= 200
          ? all
          : Array.from({ length: 200 }, () => all[Math.floor(random() * all.length)] as Element);
      const wrong: string[] = [];
      for (const el of chosen) {
        const selector = DN.selectorFor(el);
        const found = DN.queryDeep(selector);
        if (found.length !== 1 || found[0] !== el)
          wrong.push(`${el.outerHTML.slice(0, 80)} => ${selector} (${found.length})`);
      }
      return { checked: chosen.length, wrong };
    });
    expect(result.checked).toBeGreaterThan(3);
    expect(result.wrong).toEqual([]);
  });
}

test('describing an element takes under 50 ms at the median on the large page', async ({
  page,
}) => {
  await page.goto(`${HTML}/large.html`);
  await page.addScriptTag({ content: await lib() });
  const timing = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: the bundle's global
    const DN = (window as any).DN;
    const all = [...document.body.querySelectorAll('*')];
    const times: number[] = [];
    for (let i = 0; i < 60; i++) {
      const el = all[(i * 83) % all.length] as Element;
      const started = performance.now();
      DN.fingerprint(el);
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    return { elements: all.length, median: times[30] ?? 0, worst: times[59] ?? 0 };
  });
  console.log(
    `fingerprint on ${timing.elements} elements: median ${timing.median.toFixed(1)} ms, worst ${timing.worst.toFixed(1)} ms`,
  );
  expect(timing.elements).toBeGreaterThanOrEqual(5000);
  expect(timing.median).toBeLessThan(50);
});
