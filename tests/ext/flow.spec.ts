import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { dropProfile, Loaded, newProfile } from './extension';

const HTML = 'http://localhost:4100';

let profile: string;
test.beforeEach(() => {
  profile = newProfile();
});
test.afterEach(() => dropProfile(profile));

test('5 notes over 3 pages in two browser sessions make one brief and one package', async () => {
  test.setTimeout(120_000);
  let ext = await Loaded.launch(profile);
  const shop = await ext.open(`${HTML}/index.html`);
  await shop.getByRole('heading', { name: 'Basic' }).click();
  await ext.write(shop, 'Note one.');
  await ext.picture(1);
  await shop.locator('article:nth-of-type(2) .buy').click();
  await ext.write(shop, 'Note two.');
  await ext.picture(2);

  // Going to another page of the site: DOMNote comes along by itself.
  await shop.goto(`${HTML}/products.html`);
  await expect(shop.getByRole('toolbar', { name: 'DOMNote' })).toBeVisible();
  await shop.getByRole('heading', { name: 'Products' }).click();
  await ext.write(shop, 'Note three.');
  await ext.picture(3);
  await ext.context.close();

  // A new browser with the same profile: the notes are still there.
  ext = await Loaded.launch(profile);
  expect((await ext.notes()).map((n) => n.remark)).toEqual([
    'Note one.',
    'Note two.',
    'Note three.',
  ]);
  const cart = await ext.open(`${HTML}/cart.html`);
  await cart.getByRole('heading', { name: 'Your cart' }).click();
  await ext.write(cart, 'Note four.');
  await ext.picture(4);
  await cart.locator('.total').click();
  await ext.write(cart, 'Note five.');
  await ext.picture(5);

  const notes = await ext.notes();
  expect(notes.map((n) => n.number)).toEqual([1, 2, 3, 4, 5]);
  expect(notes.map((n) => n.imageError)).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);

  await ext.panel.bringToFront();
  await ext.panel.getByRole('button', { name: 'Make brief (5)' }).click();
  await ext.panel.getByRole('button', { name: 'Copy for AI' }).click();
  await expect(ext.panel.getByRole('status')).toContainText('Copied');
  const clipboard = await ext.clipboard();
  await ext.panel.bringToFront();
  expect(clipboard).toContain('5 notes');
  for (const word of ['one', 'two', 'three', 'four', 'five'])
    expect(clipboard).toContain(`> Note ${word}.`);

  const download = ext.panel.waitForEvent('download');
  await ext.panel.getByRole('button', { name: 'Save package' }).click();
  const files = unzipSync(readFileSync(await (await download).path()));
  expect(Object.keys(files).sort()).toEqual([
    'brief.md',
    'notes.json',
    'screenshots/N1.webp',
    'screenshots/N2.webp',
    'screenshots/N3.webp',
    'screenshots/N4.webp',
    'screenshots/N5.webp',
  ]);
  // The same brief, apart from the lines that name the pictures.
  const packaged = strFromU8(files['brief.md'] as Uint8Array).replace(
    /screenshots\/N\d\.webp/g,
    'available on request',
  );
  expect(packaged).toBe(clipboard);
  await ext.context.close();
});

test('password and card fields are covered in a real capture', async () => {
  const ext = await Loaded.launch(profile);
  const page = await ext.open(`${HTML}/checkout.html`);
  await page.keyboard.press('p');
  await ext.write(page, 'The whole form.');
  const note = await ext.picture(1);
  expect(note.imageError).toBeUndefined();
  const spots: { x: number; y: number }[] = [];
  for (const field of [
    'input[name=password]',
    'input[name=cardnumber]',
    'input[name=cvc]',
    'input[name=otp]',
  ]) {
    const box = await page.locator(field).boundingBox();
    if (!box) throw new Error(field);
    spots.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  }
  const colours = await ext.panel.evaluate(
    async ([imageId, points]) => {
      const image = await new Promise<{ bytes: ArrayBuffer; type: string; width: number }>(
        (done) => {
          const open = indexedDB.open('domnote');
          open.onsuccess = () => {
            const get = open.result.transaction('images').objectStore('images').get(imageId);
            get.onsuccess = () => done(get.result);
          };
        },
      );
      const bitmap = await createImageBitmap(new Blob([image.bytes], { type: image.type }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      context.drawImage(bitmap, 0, 0);
      // A page note pictures the whole window.
      const scale = bitmap.width / 1000;
      return points.map((p) =>
        Array.from(
          context
            .getImageData(Math.round(p.x * scale), Math.round(p.y * scale), 1, 1)
            .data.slice(0, 3),
        ),
      );
    },
    [note.imageId as string, spots] as const,
  );
  const cover = [75, 85, 99];
  for (const colour of colours) {
    for (const [i, value] of colour.entries()) {
      expect(Math.abs(value - (cover[i] ?? 0))).toBeLessThanOrEqual(24);
    }
  }
  await ext.context.close();
});

test('the page script reaches across worlds: exact lines in the real extension', async () => {
  const ext = await Loaded.launch(profile);
  const page = await ext.open('http://localhost:3000/');
  await page.getByRole('heading', { name: 'Choose a plan' }).click();
  await ext.write(page, 'Bigger.');
  await expect
    .poll(async () => (await ext.notes())[0]?.places[0]?.source.level, { timeout: 15_000 })
    .toBe('exact');
  expect((await ext.notes())[0]?.places[0]?.source.rendered).toMatchObject({
    file: 'src/app/page.tsx',
    line: 10,
  });
  await ext.context.close();
});

test('Go to page opens the page, shows the pin and takes a new picture', async () => {
  const ext = await Loaded.launch(profile);
  const page = await ext.open(`${HTML}/index.html`);
  await page.getByRole('heading', { name: 'Basic' }).click();
  await ext.write(page, 'Bigger.');
  await ext.picture(1);
  await page.close();

  await ext.panel.bringToFront();
  await ext.panel.getByRole('button', { name: /N1 Bigger/ }).click();
  const opened = ext.context.waitForEvent('page');
  await ext.panel.getByRole('button', { name: 'Go to page' }).click();
  const fresh = await opened;
  await ext.panel.waitForTimeout(3000);
  // What Chrome itself says, should the tab not be where it is expected.
  const tabs = await ext.panel.evaluate(async () =>
    (await chrome.tabs.query({})).map((t) => `${t.url ?? '?'} ${t.status}`),
  );
  console.log(JSON.stringify({ tabs, pages: ext.context.pages().map((p) => p.url()) }));
  console.log(await ext.panel.locator('main').innerText());
  await expect(fresh).toHaveURL(`${HTML}/index.html`);
  await expect(fresh.getByRole('button', { name: 'Note N1, Open' })).toBeVisible();
  await ext.context.close();
});

test('the sample page can be noted', async () => {
  const ext = await Loaded.launch(profile);
  const page = await ext.context.newPage();
  await page.goto(`chrome-extension://${ext.id}/sample.html`);
  await expect(page.getByRole('toolbar', { name: 'DOMNote' })).toBeVisible();
  await page.getByRole('heading', { name: 'Pro' }).click({ modifiers: ['Alt', 'Shift'] });
  await ext.write(page, 'Practice note.');
  await expect.poll(async () => (await ext.notes())[0]?.remark).toBe('Practice note.');
  await expect(page.getByRole('button', { name: 'Note N1, Open' })).toBeVisible();
  await ext.context.close();
});
