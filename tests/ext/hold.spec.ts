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

/** The colours just inside the red outline of a note's stored picture. */
const insideOutline = (ext: Loaded, imageId: string) =>
  ext.panel.evaluate(async (id) => {
    const image = await new Promise<{ bytes: ArrayBuffer; type: string }>((done) => {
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
    const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    // The outline is the only thing this red in the picture.
    let left = bitmap.width;
    let top = bitmap.height;
    let right = 0;
    let bottom = 0;
    for (let y = 0; y < bitmap.height; y++) {
      for (let x = 0; x < bitmap.width; x++) {
        const i = (y * bitmap.width + x) * 4;
        const [r = 0, g = 0, b = 0] = data.subarray(i, i + 3);
        if (r > 190 && g < 60 && b > 55 && b < 100) {
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
    }
    const at = (x: number, y: number) =>
      Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3));
    return [at(left + 20, top + 20), at(right - 20, bottom - 20)];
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
  await box.getByRole('button', { name: 'Save note' }).click();
  await expect(box).toBeHidden();
  const note = await ext.picture(1);
  expect(note.imageError).toBeUndefined();
  expect(note.tried).toEqual([{ property: 'font-size', from: was, to: '26px' }]);
  await expect(buy).toHaveCSS('font-size', was);
  await ext.context.close();
});
