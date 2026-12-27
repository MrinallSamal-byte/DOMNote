// The real extension: held keys, a slideshow that moves on, and trying a change.
import { expect, type Page, test } from '@playwright/test';
import { dropProfile, Loaded, newProfile } from './extension';

const HTML = 'http://localhost:4100';
const KEYS = { modifiers: ['Alt', 'Shift'] as ('Alt' | 'Shift')[] };

let profile: string;
test.beforeEach(() => {
  profile = newProfile();
});
test.afterEach(() => dropProfile(profile));

/** The colours just inside the outline of a note's stored picture. */
const insideOutline = (ext: Loaded, imageId: string) =>
  ext.panel.evaluate(async (id) => {
    const image = await new Promise<{
      bytes: ArrayBuffer;
      type: string;
      mark: { x: number; y: number; width: number; height: number };
    }>((done) => {
      const open = indexedDB.open('domnote');
      open.onsuccess = () => {
        const get = open.result.transaction('images').objectStore('images').get(id);
        get.onsuccess = () => done(get.result);
      };
    });
    const bitmap = await createImageBitmap(new Blob([image.bytes], { type: image.type }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
    context.drawImage(bitmap, 0, 0);
    const at = (x: number, y: number) =>
      Array.from(context.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3));
    const { x, y, width, height } = image.mark;
    return [at(x + 20, y + 20), at(x + width - 20, y + height - 20)];
  }, imageId);

const slide = (page: Page, to: number) =>
  page.evaluate((n) => (window as unknown as { slide: (to: number) => void }).slide(n), to);

test('a slideshow that moves on keeps its picture, in a real capture', async () => {
  const ext = await Loaded.launch(profile);
  // The page's own script gives the tests no hand on it from outside its world.
  const page = await ext.open(`${HTML}/hero.html`, false);
  await page.locator('#blue').click(KEYS);
  await page.waitForTimeout(700);
  await slide(page, 1);
  await page.waitForTimeout(600);
  await ext.write(page, 'Improve it.');
  const note = await ext.picture(1);
  expect(note.imageError).toBeUndefined();
  expect(note.places[0]?.attrs.id).toBe('blue');
  for (const [r = 0, g = 0, b = 0] of await insideOutline(ext, note.imageId ?? '')) {
    expect(Math.abs(r - 29) + Math.abs(g - 78) + Math.abs(b - 216)).toBeLessThan(90);
  }
  await ext.context.close();
});

test('the page works until the keys are held, also after moving to another page', async () => {
  const ext = await Loaded.launch(profile);
  const page = await ext.open(`${HTML}/index.html`, false);
  const buy = page.locator('article:nth-of-type(2) .buy');
  const box = page.getByRole('dialog', { name: 'New note' });
  await buy.click();
  await expect(page.locator('#count')).toHaveText('1');
  await expect(box).toBeHidden();

  await buy.click(KEYS);
  await expect(page.locator('#count')).toHaveText('1');
  await ext.write(page, 'First.');

  // A link is an ordinary link; DOMNote comes along, and the keys work there too.
  await page.getByRole('link', { name: 'Cart' }).click();
  await expect(page).toHaveURL(`${HTML}/cart.html`);
  await expect(page.getByRole('toolbar', { name: 'DOMNote' })).toBeVisible();
  await page.getByRole('heading', { name: 'Your cart' }).click();
  await expect(box).toBeHidden();
  await page.keyboard.down('Alt');
  await page.keyboard.down('Shift');
  await page.getByRole('heading', { name: 'Your cart' }).click();
  await page.keyboard.up('Shift');
  await page.keyboard.up('Alt');
  await ext.write(page, 'Second.');
  expect((await ext.notes()).map((n) => [n.number, n.remark])).toEqual([
    [1, 'First.'],
    [2, 'Second.'],
  ]);
  await ext.context.close();
});

test('a tried size is recorded, pictured as it was, and undone', async () => {
  const ext = await Loaded.launch(profile);
  const page = await ext.open(`${HTML}/index.html`, false);
  const buy = page.locator('article:nth-of-type(2) .buy');
  const was = await buy.evaluate((el) => getComputedStyle(el).fontSize);
  await buy.click(KEYS);
  const box = page.getByRole('dialog', { name: 'New note' });
  await box.getByRole('button', { name: 'Try changes' }).click();
  await box.getByLabel('Text size').fill('26');
  await expect(buy).toHaveCSS('font-size', '26px');
  await box.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(box).toBeHidden();
  const note = await ext.picture(1);
  expect(note.imageError).toBeUndefined();
  expect(note.tried).toEqual([{ property: 'font-size', from: was, to: '26px' }]);
  await expect(buy).toHaveCSS('font-size', was);
  await ext.context.close();
});

test('the bar on the page opens the real side panel', async () => {
  const ext = await Loaded.launch(profile);
  const page = await ext.open(`${HTML}/index.html`, false);
  const open = () =>
    ext.panel.evaluate(
      async () =>
        (
          await chrome.runtime.getContexts({
            contextTypes: ['SIDE_PANEL' as chrome.runtime.ContextType],
          })
        ).length,
    );
  expect(await open()).toBe(0);
  await page.getByRole('button', { name: /Open the DOMNote side panel/ }).click();
  await expect.poll(open).toBe(1);
  await ext.context.close();
});

test('someone who has just installed it gets a page to try, with the guide over it', async () => {
  const ext = await Loaded.launch(profile, undefined, { guide: true });
  await expect.poll(() => !!ext.welcome(), { timeout: 10_000 }).toBe(true);
  const page = ext.welcome() as Page;
  await page.bringToFront();
  const guide = page.getByRole('region', { name: 'How DOMNote works' });
  await expect(guide).toContainText('1 of 4');
  await page.getByRole('heading', { name: 'Pro' }).click(KEYS);
  await expect(guide).toContainText('3 of 4');
  await ext.write(page, 'First one.');
  await expect(guide).toContainText('4 of 4');
  await guide.getByRole('button', { name: 'Got it' }).click();
  await ext.context.close();

  // The next start opens nothing and teaches nothing: there are notes now.
  const again = await Loaded.launch(profile, undefined, { guide: true });
  const site = await again.open(`${HTML}/index.html`, false);
  await expect(site.getByRole('region', { name: 'How DOMNote works' })).toBeHidden();
  expect(again.welcome()).toBeUndefined();
  await again.context.close();
});
