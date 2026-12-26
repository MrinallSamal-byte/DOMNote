// Picking lasts as long as the keys are held; otherwise the page works as it always does.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { HTML } from './harness';

const BUY = 'article:nth-of-type(2) .buy';
const count = (page: Page) => page.locator('#count');

async function holding(page: Page, keys: string[], act: () => Promise<void>) {
  for (const key of keys) await page.keyboard.down(key);
  await act();
  for (const key of [...keys].reverse()) await page.keyboard.up(key);
}

async function hoverAt(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(selector);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
}

test('the page works as usual until the keys are held, and again when let go', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`, false);
  const outline = page.locator('domnote-overlay .outline.hover');
  await expect(page.getByRole('toolbar')).toContainText('Hold Alt+Shift to pick');

  await page.locator(BUY).click();
  await expect(count(page)).toHaveText('1');
  await expect(fake.box).toBeHidden();

  await hoverAt(page, BUY);
  await expect(outline).toHaveCount(0);
  await page.keyboard.down('Alt');
  await page.keyboard.down('Shift');
  // Under the mouse at once, before it moves.
  await expect(outline).toHaveCount(1);
  await page.locator(BUY).click();
  await page.keyboard.up('Shift');
  await page.keyboard.up('Alt');

  // The note stays open to be typed and saved; the page does not get the picking click.
  await expect(fake.box).toBeVisible();
  await expect(count(page)).toHaveText('1');
  await fake.write('Bigger.');
  expect((await fake.note(1)).remark).toBe('Bigger.');

  await page.locator(BUY).click();
  await expect(count(page)).toHaveText('2');
  await hoverAt(page, BUY);
  await expect(outline).toHaveCount(0);
});

test('one key alone, or other keys, switch nothing on', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  for (const keys of [['Shift'], ['Control', 'Shift'], ['Alt', 'Shift', 'Control']]) {
    await holding(page, keys, async () => {
      await page.locator('h1').click();
    });
    await expect(fake.box).toBeHidden();
  }
});

test('the keys can be changed, and are read from the mouse when the focus is elsewhere', async ({
  fake,
  page,
}) => {
  fake.local.set('settings', { hold: 'ctrl+shift' });
  await fake.open(`${HTML}/index.html`, false);
  await expect(page.getByRole('toolbar')).toContainText('Hold Ctrl+Shift to pick');
  // As when the side panel has the keyboard: the page hears the click and no key.
  await page.locator(BUY).click({ modifiers: ['Control', 'Shift'] });
  await expect(fake.box).toBeVisible();
  await expect(count(page)).toHaveText('0');
});

test('"Keep picking" needs no held keys, until Done', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  await page.getByRole('button', { name: 'Keep picking' }).focus();
  await page.keyboard.press('Enter');
  await page.locator(BUY).click();
  await expect(fake.box).toBeVisible();
  await fake.box.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator(BUY).click();
  await expect(count(page)).toHaveText('1');
});

test('the setting keeps picking on from the start', async ({ fake, page }) => {
  fake.local.set('settings', { keepPicking: true });
  await fake.open(`${HTML}/index.html`, false);
  await page.locator(BUY).click();
  await expect(fake.box).toBeVisible();
});

test('a drag with the keys held notes an area', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  const cards = await page.locator('.cards').boundingBox();
  if (!cards) throw new Error('cards');
  await holding(page, ['Alt', 'Shift'], async () => {
    await page.mouse.move(cards.x - 5, cards.y - 5);
    await page.mouse.down();
    await page.mouse.move(cards.x + cards.width + 5, cards.y + cards.height + 5, { steps: 6 });
    await page.mouse.up();
  });
  await expect(fake.box.locator('header strong')).toHaveText('An area');
  await fake.write('Tighter.');
  expect((await fake.note(1)).target).toBe('area');
});

test('several elements are added with the button in the box', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  await page.locator('article:nth-of-type(1) h2').click({ modifiers: ['Alt', 'Shift'] });
  await fake.box.getByRole('button', { name: 'Add more elements' }).click();
  await page.locator('article:nth-of-type(2) h2').click();
  await page.locator('article:nth-of-type(3) h2').click();
  await fake.box.getByRole('button', { name: 'Done adding' }).click();
  await expect(fake.box.locator('header strong')).toHaveText('3 elements');
  // The page is back to normal: a click on it counts.
  await page.locator('#clicks').click({ position: { x: 5, y: 5 } });
  await expect(count(page)).toHaveText('1');
  await fake.write('Same size.');
  expect((await fake.note(1)).places).toHaveLength(3);
});

test('selected words are taken up when the keys go down', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  await page.locator('h1').evaluate((el) => {
    const range = document.createRange();
    range.setStart(el.firstChild as Text, 0);
    range.setEnd(el.firstChild as Text, 10);
    window.getSelection()?.addRange(range);
  });
  await holding(page, ['Alt', 'Shift'], async () => {
    await expect(fake.box).toBeVisible();
  });
  await fake.write('Say it differently.');
  expect((await fake.note(1)).places[0]?.quote?.text).toBe('Everything');
});

test('F freezes the page while the keys are held, and the toolbar releases it', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`, false);
  await holding(page, ['Alt', 'Shift'], async () => {
    await page.keyboard.press('KeyF');
  });
  await page.getByRole('button', { name: 'Unfreeze' }).click();
  await expect(page.getByRole('button', { name: 'Unfreeze' })).toBeHidden();
});
