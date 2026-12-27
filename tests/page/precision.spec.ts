// What is highlighted is what is picked, and it is what lies under the mouse. All on a page
// built the way real ones are, with script-driven motion and links stretched over cards.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { type Fake, HTML } from './harness';

const STAGE = `${HTML}/stage.html`;

test.use({ viewport: { width: 1450, height: 1010 } });

const outline = (page: Page) => page.locator('domnote-overlay .outline.hover');
const hold = async (page: Page) => {
  await page.keyboard.down('Alt');
  await page.keyboard.down('Shift');
};
const letGo = async (page: Page) => {
  await page.keyboard.up('Shift');
  await page.keyboard.up('Alt');
};
const title = (fake: Fake) => fake.box.locator('header strong');

async function cardsInView(page: Page) {
  await page.locator('#events').evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
  await page.waitForTimeout(700);
  const card = await page.locator('.event').first().boundingBox();
  if (!card) throw new Error('card');
  return card;
}

test('the highlight follows the mouse for as long as the keys are held', async ({ fake, page }) => {
  await fake.open(`${STAGE}?every=0`, false);
  await page.mouse.move(700, 850);
  await hold(page);
  for (const [x, y] of [
    [1000, 400],
    [300, 200],
    [1330, 30],
    [200, 535],
  ] as const) {
    await page.mouse.move(x, y, { steps: 3 });
    await expect(outline(page)).toHaveCount(1);
    await expect
      .poll(async () => {
        const at = await outline(page).boundingBox();
        if (!at) return 'no highlight';
        // Boxes end between pixels, and the mouse is on whole ones.
        const inside =
          x >= at.x - 1 && x <= at.x + at.width + 1 && y >= at.y - 1 && y <= at.y + at.height + 1;
        return inside || `the mouse is at ${x}, ${y} and the highlight at ${JSON.stringify(at)}`;
      })
      .toBe(true);
  }
  await letGo(page);
  await expect(outline(page)).toHaveCount(0);
});

test('on a card that is a link all over, each part is picked itself', async ({ fake, page }) => {
  await fake.open(`${STAGE}?every=0`, false);
  const card = await cardsInView(page);
  let number = 0;
  for (const [x, y, name] of [
    [100, 80, 'Monsoon Battle poster'],
    [60, 200, 'Monsoon Battle'],
    [60, 230, 'Kolkata'],
    [card.width - 27, 28, 'Save Monsoon Battle'],
  ] as const) {
    await hold(page);
    await page.mouse.move(card.x + x, card.y + y);
    await expect(page.locator('domnote-overlay .tag')).toContainText(name);
    await page.mouse.click(card.x + x, card.y + y);
    await letGo(page);
    await expect(title(fake)).toContainText(name);
    await fake.write('Here.');
    number++;
    const place = (await fake.note(number)).places[0];
    const at = await page.locator(place?.selector ?? 'none').boundingBox();
    expect(at && card.x + x >= at.x - 1 && card.x + x <= at.x + at.width + 1).toBe(true);
    expect(at && card.y + y >= at.y - 1 && card.y + y <= at.y + at.height + 1).toBe(true);
  }
});

test('anywhere on the page, the highlight is under the mouse and is what gets picked', async ({
  fake,
  page,
}) => {
  // The strip of words never stops, so what is shown is read at the very moment of the press.
  await page.addInitScript(() => {
    window.addEventListener(
      'pointerdown',
      () => {
        const root = document.querySelector('domnote-overlay')?.shadowRoot;
        const rect = root?.querySelector('.outline')?.getBoundingClientRect();
        (window as unknown as { shown: unknown }).shown = {
          tag: root?.querySelector('.tag')?.textContent ?? '',
          at: rect && { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        };
      },
      true,
    );
  });
  await fake.open(`${STAGE}?every=0`, false);
  const wrong: string[] = [];
  for (let i = 0; i < 40; i++) {
    const x = 20 + ((i * 367) % 1400);
    const y = 10 + ((i * 211) % 900);
    await hold(page);
    await page.mouse.move(x, y);
    await expect(outline(page)).toHaveCount(1);
    await page.waitForTimeout(40);
    await page.mouse.click(x, y);
    const { at, tag } = await page.evaluate(
      () => (window as unknown as { shown: { tag: string; at?: DOMRect } }).shown,
    );
    if (
      !at ||
      x < at.x - 1 ||
      x > at.x + at.width + 1 ||
      y < at.y - 1 ||
      y > at.y + at.height + 1
    ) {
      wrong.push(`${x},${y}: outline is elsewhere (${tag})`);
    }
    await letGo(page);
    const picked = (await title(fake).textContent()) ?? '';
    if (!tag.startsWith(picked)) wrong.push(`${x},${y}: showed ${tag}, picked ${picked}`);
    await page.keyboard.press('Escape');
    await expect(fake.box).toBeHidden();
  }
  expect(wrong).toEqual([]);
});

test('a highlight moved to the parent with the arrow is what a click picks', async ({
  fake,
  page,
}) => {
  await fake.open(`${STAGE}?every=0`, false);
  const card = await cardsInView(page);
  await hold(page);
  await page.mouse.move(card.x + 60, card.y + 200);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  const shown = (await page.locator('domnote-overlay .tag').textContent()) ?? '';
  await page.mouse.click(card.x + 60, card.y + 200);
  await letGo(page);
  expect(shown.startsWith((await title(fake).textContent()) ?? '?')).toBe(true);
  await fake.write('More air.');
  expect((await fake.note(1)).places[0]?.tag).toBe('div');
});

test('a slide that moves on between press and release does not change the pick', async ({
  fake,
  page,
}) => {
  await fake.open(`${STAGE}?every=0`, false);
  await hold(page);
  await page.mouse.move(1000, 400);
  await expect(page.locator('domnote-overlay .tag')).toContainText('Dancers on a stage');
  await page.mouse.down();
  await page.evaluate(() => {
    const show = document.getElementById('show') as HTMLElement;
    for (const [i, slide] of [...show.children].entries()) {
      (slide as HTMLElement).style.opacity = i === 1 ? '1' : '0';
    }
  });
  await page.mouse.up();
  await letGo(page);
  await expect(title(fake)).toContainText('Dancers on a stage');
});

test('under a still mouse, the highlight goes over to the slide that now shows', async ({
  fake,
  page,
}) => {
  await fake.open(`${STAGE}?every=0`, false);
  await hold(page);
  await page.mouse.move(1000, 400);
  await expect(page.locator('domnote-overlay .tag')).toContainText('Dancers on a stage');
  await page.evaluate(() => (window as unknown as { next: () => void }).next());
  await expect(page.locator('domnote-overlay .tag')).toContainText('A crew in a circle');
  await letGo(page);
});

test('words selected earlier are only noted by a click on them', async ({ fake, page }) => {
  await fake.open(`${STAGE}?every=0`, false);
  const select = () =>
    page.locator('.lead').evaluate((el) => {
      const range = document.createRange();
      range.setStart(el.firstChild as Text, 0);
      range.setEnd(el.firstChild as Text, 12);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      const r = range.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
  await select();
  await hold(page);
  await expect(fake.box).toBeHidden();
  await page.mouse.click(1000, 400);
  await letGo(page);
  await expect(title(fake)).toContainText('Dancers on a stage');
  await fake.write('Smaller.');

  const on = await select();
  await hold(page);
  await page.mouse.click(on.x, on.y);
  await letGo(page);
  await expect(title(fake)).toContainText('Competitions');
  await fake.write('Another word.');
  expect((await fake.note(2)).places[0]?.quote?.text).toBe('Competitions');
});

test('a clock ticking inside a section does not cost it its picture', async ({ fake, page }) => {
  await fake.open(`${STAGE}?every=0`, false);
  await page.evaluate(() => {
    const clock = document.createElement('b');
    document.querySelector('.lead')?.append(clock);
    setInterval(() => {
      // Always as long, as a clock is. A longer text would start a line of its own now and then,
      // and a part that grows while its picture is taken rightly gets none.
      clock.textContent = new Date().toISOString().slice(11, 23);
    }, 30);
  });
  await hold(page);
  await page.locator('.lead').click({ position: { x: 10, y: 8 } });
  await letGo(page);
  await fake.write('Bolder.');
  expect((await fake.picture(1)).imageError).toBeUndefined();
});

test('unfreezing starts only what the freeze had stopped', async ({ fake, page }) => {
  await fake.open(`${STAGE}?every=0`, false);
  await cardsInView(page);
  await page.evaluate(() => {
    const el = document.querySelector('.quote') as HTMLElement;
    const held = el.animate([{ opacity: 1 }, { opacity: 0.5 }], 5000);
    held.id = 'held';
    held.pause();
    el.animate([{ color: 'red' }, { color: 'white' }], 50_000).id = 'going';
  });
  const states = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .map((a) => `${a.id || 'entrance'}:${a.playState}`)
        .sort(),
    );
  const before = await states();
  expect(before).toContain('entrance:finished');
  await page.keyboard.press('Alt+Shift+KeyF');
  await expect(page.getByRole('button', { name: 'Unfreeze' })).toBeVisible();
  expect(await states()).toContain('going:paused');
  await page.getByRole('button', { name: 'Unfreeze' }).click();
  await expect.poll(states).toEqual(before);
});

test('the name beside the highlight stays on the screen', async ({ fake, page }) => {
  await fake.open(`${STAGE}?every=0`, false);
  await hold(page);
  for (const [x, y, up] of [
    [1340, 30, 0],
    [1380, 965, 0],
    [60, 700, 1],
  ] as const) {
    await page.mouse.move(x, y);
    for (let i = 0; i < up; i++) await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(60);
    const at = await page.locator('domnote-overlay .tag').boundingBox();
    expect(
      at && at.x >= 0 && at.y >= 0 && at.x + at.width <= 1450 && at.y + at.height <= 1010,
    ).toBe(true);
  }
  await letGo(page);
});

test('a large drawing is not called an icon', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  await page.evaluate(() => {
    const draw = (id: string, size: number) =>
      `<svg id="${id}" width="${size}" height="${size}" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>`;
    const holder = document.createElement('p');
    holder.innerHTML = `${draw('large', 200)} ${draw('small', 20)}`;
    document.querySelector('main')?.prepend(holder);
  });
  for (const [id, name] of [
    ['large', 'Drawing'],
    ['small', 'Icon'],
  ] as const) {
    await page.locator(`#${id}`).click({ modifiers: ['Alt', 'Shift'] });
    await expect(title(fake)).toHaveText(name);
    await fake.box.getByRole('button', { name: 'Cancel' }).click();
  }
});
