// What the detailed review of version 1 turned up on the page and in the panel.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { draft, place } from '../unit/helpers';
import { expect, test } from './fixtures';
import { HTML, VITE } from './harness';
import { openPanel, pressMenu, projectFile } from './panel';

for (const width of [390, 320]) {
  test(`the toolbar fits a window ${width} px wide`, async ({ fake, page }) => {
    await page.setViewportSize({ width, height: 700 });
    await fake.open(`${HTML}/index.html`);
    const box = await page.getByRole('toolbar', { name: 'DOMNote' }).boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
    await expect(page.getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'More' }).click();
    for (const item of await page.getByRole('menuitem').all()) {
      await expect(item).toBeInViewport({ ratio: 1 });
    }
  });
}

test('after the extension is updated the page asks for a reload and lets clicks through', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`);
  await page.evaluate(() => {
    (window as unknown as { chrome: { runtime: { id?: string } } }).chrome.runtime.id = '';
  });
  await expect(page.getByRole('alert')).toContainText('Reload this page');
  await expect(page.getByRole('toolbar', { name: 'DOMNote' })).toBeHidden();
  await page.locator('article:nth-of-type(2) .buy').click();
  await expect(page.locator('#count')).toHaveText('1');
});

test('Go to page says why there is no new picture, or no note', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.getByRole('heading', { name: 'Basic' }).click();
  await fake.write('Bigger.');
  const note = await fake.picture(1);

  fake.captureError = 'The tab was not in front.';
  const failed = await fake.send({ type: 'overlay/flash', noteId: note.id, takeNow: true });
  expect(failed).toEqual({ ok: false, error: 'The tab was not in front.' });
  await expect(page.getByRole('status')).toContainText('The tab was not in front.');

  fake.captureError = undefined;
  // Only the two look-alikes are left: not sure enough for a picture.
  await page.locator('article:first-of-type').evaluate((el) => el.remove());
  const unsure = await fake.send({ type: 'overlay/flash', noteId: note.id, takeNow: true });
  expect(unsure).toMatchObject({ ok: false, error: expect.stringContaining('wrong place') });
  expect((await fake.note(1)).nowImageId).toBeUndefined();

  await page.evaluate(() => {
    for (const card of document.querySelectorAll('article')) card.remove();
  });
  const gone = await fake.send({ type: 'overlay/flash', noteId: note.id, takeNow: false });
  expect(gone).toEqual({ ok: false, error: 'N1 is not on this page.' });
});

test('saving from the side panel keeps "all like this" chosen on the page', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator('article:nth-of-type(2) .buy').click();
  await fake.box.getByRole('checkbox', { name: 'All 3 like this' }).check();
  await fake.choose('Fix');
  // The panel is told what is open, and again when the kind changes.
  await expect.poll(() => fake.tabs.get(1)?.box?.kind).toBe('fix');
  expect(fake.tabs.get(1)?.box?.id).toBeTruthy();
  await fake.send({
    type: 'overlay/save-box',
    kind: 'fix',
    remark: 'From the panel.',
    appliesTo: 'unset',
  });
  expect((await fake.note(1)).appliesTo).toBe('all-similar');
});

test('a page that keeps taking the keyboard is offered the side panel', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator('article:nth-of-type(2) .buy').click();
  const offer = fake.box.getByRole('button', { name: 'Type in the side panel instead' });
  await expect(offer).toBeHidden();
  const input = fake.box.getByRole('textbox', { name: 'Your note' });
  for (let i = 0; i < 2; i++) {
    await input.focus();
    await page.evaluate(() => {
      const thief = document.querySelector('a') as HTMLElement;
      thief.focus();
    });
    await page.waitForTimeout(150);
  }
  await expect(offer).toBeVisible();
  await offer.click();
  await expect(page.getByRole('status')).toContainText('side panel');
  expect(fake.tabs.get(1)?.box?.title).toBe('"Buy" button');
});

test('error lines on a Fix note lose the path to files on disk', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.evaluate(() => console.error('boom at /home/alice/shop/src/cart.ts:3:1'));
  await page.locator('article:nth-of-type(2) .buy').click();
  await fake.choose('Fix');
  await fake.write('Broken.');
  expect((await fake.note(1)).errors).toEqual(['boom at …/src/cart.ts:3:1']);
});

test('a page opened from a file does not put its folders into the note', async ({ fake, page }) => {
  const root = mkdtempSync(join(tmpdir(), 'domnote-private-name-'));
  mkdirSync(join(root, 'site'));
  writeFileSync(join(root, 'site', 'index.html'), '<title>Local</title><h1>Hello there</h1>');
  try {
    await fake.open(`file://${root}/site/index.html`);
    await page.getByRole('heading', { name: 'Hello there' }).click();
    await fake.write('Bigger.');
    const note = await fake.note(1);
    expect(note.page.url).toBe('file:///…/site/index.html');
    expect(note.page.routeKey).toBe('/site/index.html');
    expect(JSON.stringify(note)).not.toContain('private-name');
    await expect(page.getByRole('button', { name: 'Note N1, Open' })).toBeVisible();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('hovering on a development site names the component', async ({ fake, page }) => {
  await fake.open(`${VITE}/`);
  await page.getByRole('button', { name: 'Buy Pro' }).hover();
  await expect(page.locator('domnote-overlay .tag')).toHaveText(/^Buy ProBuyButton$/);
});

test.describe('side panel', () => {
  test.use({
    viewport: { width: 400, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });

  const two = () => [
    draft(),
    draft({
      remark: 'The total ignores the discount and the label is cut off when the price is long.',
      places: [place({ selector: 'b' })],
    }),
  ];

  const makeBrief = async (page: Page) => {
    await page.getByRole('button', { name: 'Copy 2 notes for AI' }).click();
    await expect(page.getByRole('status')).toContainText('Copied');
    return page.evaluate(() => navigator.clipboard.readText());
  };

  test('checkboxes stay the same size beside long remarks', async ({ page }) => {
    await openPanel(page, await projectFile(two()));
    await pressMenu(page, 'Other ways to send', 'Choose notes');
    const widths = await page
      .getByRole('checkbox')
      .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().width));
    expect(widths).toEqual([16, 16, 16]);
  });

  test('a brief can be copied again, and a deleted note still counts in it', async ({ page }) => {
    await openPanel(page, await projectFile(two()));
    const copied = await makeBrief(page);
    const id = /DN-\w{4}-1/.exec(copied)?.[0] ?? '';

    await page.getByRole('button', { name: /^Notes/ }).click();
    await page.getByRole('button', { name: /The total ignores/ }).click();
    await pressMenu(page, 'More', 'Delete');

    await page.getByRole('button', { name: /^Results/ }).click();
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await pressMenu(page, 'More', 'Copy the brief again');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(copied);

    await page
      .getByRole('textbox', { name: "The AI's reply" })
      .fill(
        `{"brief":"${id}","results":[{"id":"N1","status":"done","files":["a.tsx"],"summary":"x"}]}`,
      );
    await page.getByRole('button', { name: 'Read reply' }).click();
    await expect(page.getByTestId('tally')).toHaveText('1 of 2 done, 1 deleted');
    await expect(page.getByText('Deleted after this brief was made: N2.')).toBeVisible();
  });

  test('the note box in the panel never carries text over to another element', async ({ page }) => {
    await openPanel(page);
    const show = (box: object | null) =>
      page.evaluate((value) => {
        (window as unknown as { __setSession: (v: object) => void }).__setSession({
          'tab:1': { url: 'http://localhost:3000/', picking: true, box: value },
        });
      }, box);
    const field = page.getByRole('textbox', { name: 'Your note' });

    // Before there is any project, which is when the first note is being written.
    await show({ id: 'a', title: '"Buy" button', similar: 3, kind: 'change', remark: '' });
    await field.fill('Meant for the first button.');
    await show({ id: 'b', title: '"Buy" button', similar: 3, kind: 'fix', remark: '' });
    await expect(field).toHaveValue('');
    await expect(page.getByRole('combobox', { name: 'Kind of note' })).toHaveValue('fix');

    // What was typed on the page comes across when the page hands over.
    await show({ id: 'b', title: '"Buy" button', similar: 3, kind: 'fix', remark: 'Half typed' });
    await expect(field).toHaveValue('Half typed');
    await show(null);
    await expect(field).toBeHidden();
  });

  test('an address that only looks local is not treated as local', async ({ page }) => {
    const away = 'https://localhost.evil.example';
    await openPanel(
      page,
      await projectFile([
        draft({ page: { url: `${away}/`, origin: away, routeKey: '/', title: 'X' } }),
      ]),
    );
    await expect(page.getByText("DOMNote can't change this site.")).toBeVisible();
  });

  test('plain words for hidden parts, and the import button shows focus', async ({ page }) => {
    await openPanel(page, await projectFile(two()));
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByText('This project', { exact: true }).click();
    await page.getByRole('textbox', { name: 'Extra parts to hide' }).fill('((');
    await page.getByRole('button', { name: 'Save hidden parts' }).click();
    await expect(page.getByRole('alert')).toHaveText(
      '“((” is not a CSS pattern DOMNote understands.',
    );
    await expect(page.getByRole('main')).not.toContainText('selector');

    const button = page.locator('label.btn');
    await page.getByRole('button', { name: 'Back up this project' }).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Import a project file')).toBeFocused();
    await expect(button).toHaveCSS('outline-style', 'solid');
  });
});
