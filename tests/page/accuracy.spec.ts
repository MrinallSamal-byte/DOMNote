// What is picked is what is outlined, pinned, pictured and described. Each test reads the
// saved picture and compares it with where the element really was.
import type { Page } from '@playwright/test';
import { cutAround } from './cut';
import { expect, test } from './fixtures';
import { type Fake, HTML } from './harness';

type Rgb = [number, number, number];

const WINDOW = { width: 1000, height: 700 };
const LINE: Rgb = [31, 85, 217];

/**
 * The outline of a picture: where it was drawn, and what the picture itself holds just
 * inside its four corners. Those pixels are the proof that it is on the right thing.
 */
async function outlineIn(fake: Fake, page: Page, imageId: string) {
  const image = await fake.store.getImage(imageId);
  const outline = fake.outline;
  if (!image || !outline) throw new Error('no picture');
  const reader = await page.context().newPage();
  const colours = await reader.evaluate(
    async ([data, type, box]) => {
      const bitmap = await createImageBitmap(
        await (await fetch(`data:${type};base64,${data}`)).blob(),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no canvas');
      context.drawImage(bitmap, 0, 0);
      const at = (x: number, y: number) =>
        Array.from(context.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3));
      const { x, y, width, height } = box;
      return {
        inside: [
          at(x + 14, y + 14),
          at(x + width - 14, y + 14),
          at(x + 14, y + height - 14),
          at(x + width - 14, y + height - 14),
        ],
        line: at(x - 2, y + height / 2),
      };
    },
    [Buffer.from(image.bytes).toString('base64'), image.type, outline] as const,
  );
  await reader.close();
  await page.bringToFront();
  const box = {
    left: outline.x,
    top: outline.y,
    right: outline.x + outline.width,
    bottom: outline.y + outline.height,
  };
  return { box, ...colours };
}

/** The picture's outline sits where the element was when it was picked. */
async function expectPictureOf(
  fake: Fake,
  page: Page,
  number: number,
  was: { x: number; y: number; width: number; height: number },
  colour: Rgb,
) {
  const note = await fake.picture(number);
  expect(note.imageError).toBeUndefined();
  const picture = await outlineIn(fake, page, note.imageId ?? '');
  const { left, top } = cutAround(was, WINDOW);
  expect(Math.abs(picture.box.left - (was.x - left))).toBeLessThanOrEqual(5);
  expect(Math.abs(picture.box.top - (was.y - top))).toBeLessThanOrEqual(5);
  expect(Math.abs(picture.box.right - picture.box.left - was.width)).toBeLessThanOrEqual(8);
  expect(Math.abs(picture.box.bottom - picture.box.top - was.height)).toBeLessThanOrEqual(8);
  for (const inside of picture.inside) {
    for (const [i, value] of inside.entries()) {
      expect(Math.abs(value - (colour[i] ?? 0)), `inside ${inside}`).toBeLessThanOrEqual(40);
    }
  }
  // The blue line itself is there.
  for (const [i, value] of picture.line.entries()) {
    expect(Math.abs(value - (LINE[i] ?? 0)), `line ${picture.line}`).toBeLessThanOrEqual(50);
  }
  return note;
}

const HERO = `${HTML}/hero.html`;
const BLUE: Rgb = [29, 78, 216];
const slide = (page: Page, to: number) =>
  page.evaluate((n) => (window as unknown as { slide: (to: number) => void }).slide(n), to);

async function boxOf(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(selector);
  return box;
}

test.use({ viewport: WINDOW });

test('a slideshow that moves on while the note is typed', async ({ fake, page }) => {
  await fake.open(HERO);
  const was = await boxOf(page, '#blue');
  await page.mouse.click(was.x + 150, was.y + 160);
  await expect(fake.box.locator('header strong')).toContainText('Blue dancer');
  await page.waitForTimeout(400);
  await slide(page, 1);
  await page.waitForTimeout(600);
  await fake.write('Improve it.');

  const note = await expectPictureOf(fake, page, 1, was, BLUE);
  expect(note.places[0]?.attrs.id).toBe('blue');
  expect(note.places[0]?.rect.x).toBeCloseTo(was.x, 0);
  // Its slide is clipped away now, so nothing stands where the pin would be.
  await expect(page.getByRole('button', { name: /Note N1/ })).toBeHidden();
  await slide(page, 0);
  const pin = page.getByRole('button', { name: /Note N1/ });
  await expect(pin).toBeVisible();
  await expect
    .poll(async () => Math.abs(((await pin.boundingBox())?.x ?? 0) - was.x))
    .toBeLessThanOrEqual(2);
});

test('a fading slideshow: the slide that shows is picked, not one lying over it', async ({
  fake,
  page,
}) => {
  await fake.open(HERO);
  const was = await boxOf(page, '#first');
  await page.mouse.move(was.x + 100, was.y + 100);
  await expect(page.locator('domnote-overlay .tag')).toContainText('First poster');
  await page.mouse.click(was.x + 100, was.y + 100);
  await expect(fake.box.locator('header strong')).toContainText('First poster');
  await fake.write('Brighter.');
  await expectPictureOf(fake, page, 1, was, [14, 116, 144]);
});

for (const [id, name, colour] of [
  ['shaded', 'a shade drawn over it', [87, 32, 174]],
  ['caught', 'an empty layer over it', [190, 24, 93]],
] as const) {
  test(`a picture with ${name} is picked itself`, async ({ fake, page }) => {
    await fake.open(HERO);
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    const was = await boxOf(page, `#${id}`);
    await page.mouse.click(was.x + 100, was.y + 80);
    await fake.write('Sharper.');
    const note = await expectPictureOf(fake, page, 1, was, [...colour] as Rgb);
    expect(note.places[0]?.attrs.id).toBe(id);
  });
}

test('a slideshow moved on before the picture could be taken gives no wrong picture', async ({
  fake,
  page,
}) => {
  await fake.open(HERO);
  const was = await boxOf(page, '#blue');
  // Gone in the same instant as the click: there is nothing right left to photograph.
  fake.captureDelay = 900;
  await page.mouse.click(was.x + 150, was.y + 160);
  await page.evaluate(() => {
    const track = document.getElementById('track') as HTMLElement;
    track.style.transition = 'none';
    track.style.transform = 'translateX(-300px)';
  });
  await fake.write('Gone.');
  const note = await fake.picture(1);
  expect(note.places[0]?.attrs.id).toBe('blue');
  expect(note.imageId).toBeUndefined();
  expect(note.imageError).toBeTruthy();
});

const LAYOUTS = `${HTML}/layouts.html`;

/** Picks an element by a click in the middle of what shows of it, and checks the picture. */
async function pickAndCheck(
  fake: Fake,
  page: Page,
  selector: string,
  colour: Rgb,
  shows?: { x: number; y: number; width: number; height: number },
) {
  const was = shows ?? (await boxOf(page, selector));
  await page.mouse.click(was.x + was.width / 2 + 30, was.y + was.height / 2);
  await fake.write('Here.');
  return expectPictureOf(fake, page, 1, was, colour);
}

test('a scaled element', async ({ fake, page }) => {
  await fake.open(LAYOUTS);
  const note = await pickAndCheck(fake, page, '#scaled', [21, 128, 61]);
  expect(note.places[0]?.attrs.id).toBe('scaled');
});

test('a scrolled page, under a sticky header', async ({ fake, page }) => {
  await fake.open(LAYOUTS);
  await page.evaluate(() => window.scrollTo(0, 150));
  const note = await pickAndCheck(fake, page, '#scaled', [21, 128, 61]);
  expect(note.places[0]?.attrs.id).toBe('scaled');
});

test('a row half scrolled out of its own box is outlined where it shows', async ({
  fake,
  page,
}) => {
  await fake.open(LAYOUTS);
  await page.locator('.scroller').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.locator('.scroller').evaluate((el) => {
    el.scrollTop = 50;
  });
  const row = await boxOf(page, '#first-row');
  const port = await boxOf(page, '.scroller');
  const top = Math.max(row.y, port.y + 1);
  const note = await pickAndCheck(fake, page, '#first-row', [194, 65, 12], {
    x: row.x,
    y: top,
    width: row.width,
    height: row.y + row.height - top,
  });
  expect(note.places[0]?.attrs.id).toBe('first-row');
});

test('a button that never stops drifting is held still for its picture', async ({ fake, page }) => {
  await fake.open(LAYOUTS);
  await page.locator('#drifting').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const at = await boxOf(page, '#drifting');
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await fake.write('Stop.');
  const note = await fake.picture(1);
  expect(note.imageError).toBeUndefined();
  const picture = await outlineIn(fake, page, note.imageId ?? '');
  // The outline holds the button's own colour, and the button moves again afterwards.
  for (const inside of picture.inside) {
    expect(Math.abs((inside[2] ?? 0) - 217), `inside ${inside}`).toBeLessThanOrEqual(40);
  }
  expect(Math.abs(picture.box.right - picture.box.left - 260)).toBeLessThanOrEqual(10);
  const first = await boxOf(page, '#drifting');
  await page.waitForTimeout(400);
  expect((await boxOf(page, '#drifting')).x).not.toBeCloseTo(first.x, 0);
});

test('something a script keeps moving is pictured rightly or not at all', async ({
  fake,
  page,
}) => {
  await fake.open(LAYOUTS);
  await page.locator('#runner').evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
  });
  const at = await boxOf(page, '#runner');
  fake.captureDelay = 120;
  await page.locator('#runner').evaluate((el) => {
    let x = 0;
    setInterval(() => {
      x = (x + 40) % 600;
      (el as HTMLElement).style.left = `${x}px`;
    }, 40);
  });
  await page.mouse.click(at.x + 5, at.y + at.height / 2).catch(() => undefined);
  if (await fake.box.isVisible()) {
    // The box stays where it is, or its buttons would be hard to press.
    const spots = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const box = await fake.box.boundingBox();
      spots.add(`${box?.x}`);
      await page.waitForTimeout(50);
    }
    expect([...spots]).toHaveLength(1);
    await fake.write('Fast.');
    const note = await fake.picture(1);
    expect(note.imageId).toBeUndefined();
    expect(note.imageError).toContain('moved');
  }
});

test('an element in a frame that is drawn smaller than it is', async ({ fake, page }) => {
  await fake.open(LAYOUTS);
  await page.locator('#small-frame').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const button = page.frameLocator('#small-frame').locator('#framed');
  const was = await button.boundingBox();
  if (!was) throw new Error('no button');
  await page.mouse.click(was.x + was.width / 2 + 40, was.y + was.height / 2);
  await fake.write('In the frame.');
  const note = await expectPictureOf(fake, page, 1, was, [14, 116, 144]);
  expect(note.places[0]?.attrs.id).toBe('framed');
});

test('a window that changes size during the capture gives no wrong picture', async ({
  fake,
  page,
}) => {
  await fake.open(LAYOUTS);
  const at = await boxOf(page, '#plain');
  fake.captureDelay = 400;
  await page.mouse.click(at.x + 100, at.y + 60);
  let width = 1000;
  // The side panel opening or closing does this.
  const shrink = setInterval(() => {
    width -= 60;
    void page.setViewportSize({ width, height: 700 }).catch(() => undefined);
  }, 150);
  await fake.write('Resize.');
  const note = await fake.picture(1);
  clearInterval(shrink);
  expect(note.imageId).toBeUndefined();
  expect(note.imageError).toContain('moved');
});

for (const scale of [1.25, 2]) {
  test.describe(`display scaling ${scale}`, () => {
    test.use({ deviceScaleFactor: scale });
    test('the outline is on the element', async ({ fake, page }) => {
      await fake.open(LAYOUTS);
      const was = await boxOf(page, '#plain');
      await page.mouse.click(was.x + 100, was.y + 60);
      await fake.write('Sharp.');
      const note = await fake.picture(1);
      const picture = await outlineIn(fake, page, note.imageId ?? '');
      const { left, top } = cutAround(was, WINDOW);
      expect(Math.abs(picture.box.left - (was.x - left) * scale)).toBeLessThanOrEqual(8);
      expect(Math.abs(picture.box.top - (was.y - top) * scale)).toBeLessThanOrEqual(8);
      expect(
        Math.abs(picture.box.right - picture.box.left - was.width * scale),
      ).toBeLessThanOrEqual(14);
    });
  });
}

test('zoomed in with two fingers, the outline is still on the element', async ({ fake, page }) => {
  await fake.open(LAYOUTS);
  const was = await boxOf(page, '#plain');
  await page.mouse.click(was.x + 100, was.y + 60);
  await expect(fake.box).toBeVisible();
  await fake.write('Before zoom.');
  await fake.picture(1);
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  const rect = (await fake.send({
    type: 'shot/measure',
    noteId: (await fake.note(1)).id,
    which: 'now',
  })) as { ok: boolean; viewport: { width: number }; rect: { width: number } };
  await fake.send({ type: 'shot/after', noteId: (await fake.note(1)).id, which: 'now' });
  // The window in the picture is half as wide in page pixels, and the element is not.
  expect(rect.viewport.width).toBeLessThanOrEqual(501);
  expect(rect.rect.width).toBeCloseTo(was.width, 0);
});
