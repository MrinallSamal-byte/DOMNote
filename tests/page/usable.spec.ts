// Accessibility, the keyboard alone, and speed with many notes.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { NoteDraft, Place } from '../../src/core/schema';
import { draft, place } from '../unit/helpers';
import { expect, test } from './fixtures';
import { HTML, lib } from './harness';
import { openPanel, pressMenu, projectFile } from './panel';

async function serious(page: Page, include?: string) {
  const axe = new AxeBuilder({ page });
  if (include) axe.include(include);
  const { violations } = await axe.analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    test('the note box has no serious accessibility problem', async ({ fake, page }) => {
      await fake.open(`${HTML}/index.html`);
      await page.locator('article:nth-of-type(2) .buy').click();
      await expect(fake.box).toBeVisible();
      expect(await serious(page, 'domnote-overlay')).toEqual([]);
      await fake.box.getByRole('textbox').fill('Text');
      expect(await serious(page, 'domnote-overlay')).toEqual([]);
      await fake.box.getByRole('button', { name: 'Try changes' }).click();
      expect(await serious(page, 'domnote-overlay')).toEqual([]);
      await fake.box.getByRole('button', { name: 'More' }).click();
      expect(await serious(page, 'domnote-overlay')).toEqual([]);
    });

    test('the side panel has no serious accessibility problem', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.setViewportSize({ width: 400, height: 800 });
      const notes = [draft(), draft({ remark: 'Another.', places: [place({ selector: 'a' })] })];
      await openPanel(page, await projectFile(notes));
      const checks: string[] = [];
      const check = async (name: string) => {
        for (const problem of await serious(page)) checks.push(`${name}: ${problem}`);
      };
      await check('notes');
      await page.getByRole('button', { name: /N1/ }).click();
      await check('note');
      await page.getByRole('button', { name: 'Notes', exact: true }).click();
      await page.getByRole('button', { name: 'Other ways to send' }).click();
      await check('menu');
      await page.getByRole('menuitem', { name: 'Send pictures too' }).click();
      await check('brief');
      await page.getByRole('checkbox', { name: 'With pictures, as a zip file' }).uncheck();
      await page.getByRole('button', { name: 'Copy 2 notes for AI' }).click();
      await expect(page.getByRole('status')).toContainText('Copied');
      await check('results');
      await pressMenu(page, 'More', 'Mark by hand');
      await page.getByRole('button', { name: 'N1 done' }).click();
      await page.getByRole('button', { name: 'Review 1' }).click();
      await check('review');
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByText('This project', { exact: true }).click();
      await check('settings');
      expect(checks).toEqual([]);
    });
  });
}

test('a note can be made with the keyboard alone', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  // Down the page: nav, main, its first section, the heading.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(fake.box.locator('header strong')).toHaveText('Everything for your desk');
  await page.keyboard.type('Make it shorter.');
  await page.keyboard.press('Control+Enter');
  await expect(fake.box).toBeHidden();
  expect((await fake.note(1)).remark).toBe('Make it shorter.');
  await expect(page.locator('#count')).toHaveText('0');
});

test('a brief can be copied with the keyboard alone', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openPanel(page, await projectFile([draft()]));
  const reach = async (name: RegExp | string) => {
    const target = page.getByRole('button', { name });
    for (let i = 0; i < 40; i++) {
      if (await target.evaluate((el) => el === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`Tab never reached ${name}`);
  };
  await reach('Copy 1 note for AI');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('1 note for');
});

test('200 notes on the large page: scrolling keeps up', async ({ fake, page }) => {
  test.setTimeout(120_000);
  await page.goto(`${HTML}/large.html`);
  await page.addScriptTag({ content: await lib() });
  const places = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: the bundle's global
    const DN = (window as any).DN;
    const items = [...document.querySelectorAll('article.item')];
    return Array.from({ length: 200 }, (_, i) => {
      const item = items[i] as Element;
      return DN.fingerprint(item.querySelector(i % 2 ? 'h3' : 'button'));
    }) as unknown[];
  });
  for (const found of places) {
    const note: NoteDraft = draft({
      page: { url: `${HTML}/large.html`, origin: HTML, routeKey: '/large.html', title: 'Large' },
      places: [found as Place],
    });
    await fake.store.createNote(note);
  }

  await page.addInitScript(() => {
    const w = window as unknown as { long: number[] };
    w.long = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) w.long.push(Math.round(entry.duration));
    }).observe({ type: 'longtask', buffered: true });
  });
  await fake.open(`${HTML}/large.html`);
  await expect(page.getByRole('button', { name: /^Note N1,/ })).toBeVisible({ timeout: 60_000 });
  await expect
    .poll(async () => (await fake.notes()).filter((n) => n.attach).length, { timeout: 60_000 })
    .toBe(200);
  // Count only what happens while scrolling and while the page changes under the pins.
  await page.evaluate(() => {
    (window as unknown as { long: number[] }).long = [];
  });
  for (let i = 0; i < 30; i++) {
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(40);
  }
  await page.evaluate(() =>
    document.querySelector('article.item')?.setAttribute('data-changed', '1'),
  );
  await page.waitForTimeout(3000);
  const long = await page.evaluate(() => (window as unknown as { long: number[] }).long);
  console.log(`long tasks with 200 notes: ${long.length ? `${long.join(', ')} ms` : 'none'}`);
  expect(Math.max(0, ...long)).toBeLessThanOrEqual(100);
  const states = (await fake.notes()).map((n) => n.attach);
  expect(states.filter((s) => s === 'attached').length).toBe(200);
});
