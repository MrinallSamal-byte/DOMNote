import type { Page } from '@playwright/test';
import { cutAround } from './cut';
import { expect, test } from './fixtures';
import { type Fake, HTML, lib } from './harness';

/** Colours of a stored picture at the given points. */
async function sample(fake: Fake, page: Page, imageId: string, points: { x: number; y: number }[]) {
  const image = await fake.store.getImage(imageId);
  if (!image) throw new Error('no picture');
  const reader = await page.context().newPage();
  const colours = await reader.evaluate(
    async ([data, type, at]) => {
      const bitmap = await createImageBitmap(
        await (await fetch(`data:${type};base64,${data}`)).blob(),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no canvas');
      context.drawImage(bitmap, 0, 0);
      return at.map((p) =>
        Array.from(context.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data.slice(0, 3)),
      );
    },
    [Buffer.from(image.bytes).toString('base64'), image.type, points] as const,
  );
  await reader.close();
  await page.bringToFront();
  return { colours, width: image.width, height: image.height };
}

const near = (colour: number[] | undefined, expected: number[]) =>
  !!colour && colour.every((v, i) => Math.abs(v - (expected[i] ?? 0)) <= 24);

const COVER = [75, 85, 99];

/** Picks the Pro card's button and checks the crop against the element's own box. */
async function checkCrop(fake: Fake, page: Page, ratio: number, scroll = 0) {
  await fake.open(`${HTML}/index.html`);
  if (scroll) await page.evaluate((y) => window.scrollTo(0, y), scroll);
  const button = page.locator('article:nth-of-type(2) .buy');
  await button.click();
  await fake.write('Picture this.');
  const note = await fake.picture(1);
  expect(note.imageError).toBeUndefined();
  const box = await button.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error('no box');
  const cut = cutAround(box, viewport);
  const { left, top } = cut;
  // Never saved wider than 1280 px.
  const size = Math.min(ratio, 1280 / cut.width);
  const width = cut.width * size;
  const height = cut.height * size;
  // Just left of the element, in the picture's own pixels: the outline, which is blue.
  const picture = await sample(fake, page, note.imageId ?? '', [
    { x: Math.floor((box.x - left) * size) - 2, y: (box.y - top + box.height / 2) * size },
    { x: 4, y: 4 },
  ]);
  expect(Math.abs(picture.width - width)).toBeLessThanOrEqual(2);
  expect(Math.abs(picture.height - height)).toBeLessThanOrEqual(2);
  const [r = 0, , b = 0] = picture.colours[0] ?? [];
  expect(b - r, `outline ${picture.colours[0]}`).toBeGreaterThan(120);
  const [cornerR = 0, , cornerB = 0] = picture.colours[1] ?? [];
  expect(cornerB - cornerR).toBeLessThan(40);
}

for (const ratio of [1, 2, 1.5]) {
  test.describe(`screen ratio ${ratio}`, () => {
    test.use({ deviceScaleFactor: ratio });
    test('the crop is right', async ({ fake, page }) => {
      await checkCrop(fake, page, ratio);
    });
  });
}

test.describe('125% zoom', () => {
  // Zoomed pages have fewer CSS pixels and more device pixels for each.
  test.use({ deviceScaleFactor: 1.25, viewport: { width: 1024, height: 576 } });
  test('the crop is right', async ({ fake, page }) => {
    await checkCrop(fake, page, 1.25);
  });
});

test.describe('after scrolling', () => {
  test.use({ viewport: { width: 1000, height: 320 } });
  test('the crop is right', async ({ fake, page }) => {
    await checkCrop(fake, page, 1, 140);
  });
});

test.describe('hidden parts', () => {
  test.use({ viewport: { width: 1000, height: 800 }, deviceScaleFactor: 2 });

  test('fields that must stay private are covered', async ({ fake, page }) => {
    await fake.open(`${HTML}/checkout.html`);
    await page.getByRole('heading', { name: 'Checkout' }).click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('e');
    await page.keyboard.press('p');
    await fake.write('The whole form.');
    const note = await fake.picture(1);
    const fields = [
      'input[name=password]',
      'input[name=cardnumber]',
      'input[name=cvc]',
      'input[name=otp]',
      '[data-domnote-mask]',
    ];
    const points = [];
    for (const field of fields) {
      const box = await page.locator(field).boundingBox();
      if (!box) throw new Error(field);
      // A page note pictures the whole window, so picture pixels are window pixels.
      const scale = (await fake.store.getImage(note.imageId ?? ''))?.width ?? 0;
      const k = scale / 1000;
      points.push({ x: (box.x + box.width / 2) * k, y: (box.y + box.height / 2) * k });
      points.push({ x: (box.x + 1) * k, y: (box.y + 1) * k });
    }
    const { colours } = await sample(fake, page, note.imageId ?? '', points);
    colours.forEach((colour, i) => {
      expect(near(colour, COVER), `${fields[Math.floor(i / 2)]} is ${colour}`).toBe(true);
    });
  });

  test('nothing private is in any saved note', async ({ fake, page }) => {
    await fake.open(`${HTML}/checkout.html`);
    await page.locator('input[name=password]').click();
    await fake.write('One.');
    await page.locator('input[name=cardnumber]').click({ modifiers: ['Shift'] });
    await fake.write('Two.');
    await page.locator('textarea[name=gift]').click();
    await fake.write('Three.');
    await page.locator('[data-domnote-mask]').click();
    await fake.write('Four.');
    await page.keyboard.press('a');
    const form = await page.locator('#pay-form').boundingBox();
    if (!form) throw new Error('no form');
    await page.mouse.move(form.x - 4, form.y - 4);
    await page.mouse.down();
    await page.mouse.move(form.x + form.width + 4, form.y + form.height + 4, { steps: 5 });
    await page.mouse.up();
    await fake.write('Five.');
    await page.keyboard.press('e');
    // The label holds the field, so this reads through it.
    await page.getByText('Password').click({ position: { x: 60, y: 6 } });
    await fake.write('Six.');

    await expect.poll(async () => (await fake.notes()).length).toBe(6);
    const saved = JSON.stringify(await fake.notes());
    for (const secret of [
      'hunter2',
      '4242 4242',
      '246810',
      'keep this private',
      'secret-balance',
      'someone@fixture',
      '987',
    ]) {
      const found =
        secret === '987'
          ? /(?<!\d)987(?!\d)/.test(saved.replace(/"(x|y|width|height)":[\d.]+/g, ''))
          : saved.includes(secret);
      expect(found, secret).toBe(false);
    }
  });

  test('page text that looks like a key or an address is hidden in the note', async ({
    fake,
    page,
  }) => {
    await fake.open(`${HTML}/cart.html`);
    await page.getByText('Questions? Write to').click();
    await fake.write('Reword.');
    const saved = JSON.stringify(await fake.note(1));
    expect(saved).toContain('[hidden]');
    expect(saved).not.toContain('support@fixture.example');
    expect(saved).not.toContain('live-51H8');
  });
});

test('ten notes in quick succession all get a picture or a reason', async ({ fake, page }) => {
  test.setTimeout(120_000);
  await fake.open(`${HTML}/products.html`);
  for (let i = 0; i < 10; i++) {
    const item = page.getByTestId(`product-${(i % 6) + 1}`);
    await item.getByRole(i < 6 ? 'button' : 'heading').click();
    await fake.write(`Note number ${i + 1}.`);
  }
  await expect
    .poll(async () => (await fake.notes()).filter((n) => n.imageId || n.imageError).length, {
      timeout: 40_000,
    })
    .toBe(10);
  const notes = await fake.notes();
  expect(notes.map((n) => n.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  for (const note of notes) expect(note.imageId ?? note.imageError).toBeTruthy();
});

test('a picture that fails still leaves the note, and says why', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  fake.captureError = 'Either the <all_urls> or activeTab permission is required.';
  await page.getByRole('heading', { name: 'Basic' }).click();
  await fake.write('Still saved.');
  const note = await fake.picture(1);
  expect(note.remark).toBe('Still saved.');
  expect(note.imageId).toBeUndefined();
  expect(note.imageError).toBe('No picture: click the DOMNote icon on this tab first.');
});

test('the helper bundle builds', async () => {
  expect((await lib()).length).toBeGreaterThan(1000);
});
