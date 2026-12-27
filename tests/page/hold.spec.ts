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
  await expect(page.getByRole('toolbar')).toContainText('Hold Alt+Shift and click');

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
  fake.local.set('settings', { hold: 'ctrl+shift', guide: 'done' });
  await fake.open(`${HTML}/index.html`, false);
  await expect(page.getByRole('toolbar')).toContainText('Hold Ctrl+Shift and click');
  // As when the side panel has the keyboard: the page hears the click and no key.
  await page.locator(BUY).click({ modifiers: ['Control', 'Shift'] });
  await expect(fake.box).toBeVisible();
  await expect(count(page)).toHaveText('0');
});

test('picking without held keys lasts until Done', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  const bar = page.getByRole('toolbar', { name: 'DOMNote' });
  await bar.getByRole('button', { name: 'More' }).focus();
  // With the keyboard: the first choice has the focus once the menu is open.
  await page.keyboard.press('Enter');
  await expect(bar.getByRole('menuitem', { name: 'Pick without holding keys' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.locator(BUY).click();
  await expect(fake.box).toBeVisible();
  await fake.box.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator(BUY).click();
  await expect(count(page)).toHaveText('1');
});

test('the setting keeps picking on from the start', async ({ fake, page }) => {
  fake.local.set('settings', { keepPicking: true, guide: 'done' });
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
  await fake.choose('Add another part');
  await page.locator('article:nth-of-type(2) h2').click();
  await page.locator('article:nth-of-type(3) h2').click();
  await fake.box.getByRole('button', { name: 'Done' }).click();
  await expect(fake.box.locator('header strong')).toHaveText('3 parts');
  // The page is back to normal: a click on it counts.
  await page.locator('#clicks').click({ position: { x: 5, y: 5 } });
  await expect(count(page)).toHaveText('1');
  await fake.write('Same size.');
  expect((await fake.note(1)).places).toHaveLength(3);
});

test('selected words are noted with a click on them, not by the keys alone', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`, false);
  await page.locator('h1').evaluate((el) => {
    const range = document.createRange();
    range.setStart(el.firstChild as Text, 0);
    range.setEnd(el.firstChild as Text, 10);
    window.getSelection()?.addRange(range);
  });
  // Words are often still selected from copying them, so the keys alone open nothing.
  await holding(page, ['Alt', 'Shift'], async () => {
    await page.waitForTimeout(300);
    await expect(fake.box).toBeHidden();
  });
  const at = await page.locator('h1').boundingBox();
  await page.mouse.click((at?.x ?? 0) + 20, (at?.y ?? 0) + (at?.height ?? 0) / 2);
  await expect(fake.box).toBeHidden();
  await page.locator('h1').evaluate((el) => {
    const range = document.createRange();
    range.setStart(el.firstChild as Text, 0);
    range.setEnd(el.firstChild as Text, 10);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  });
  await holding(page, ['Alt', 'Shift'], async () => {
    await page.mouse.click((at?.x ?? 0) + 20, (at?.y ?? 0) + (at?.height ?? 0) / 2);
  });
  await fake.write('Say it differently.');
  expect((await fake.note(1)).places[0]?.quote?.text).toBe('Everything');
});

test('what lies under a pin can be picked while the keys are held', async ({ fake, page }) => {
  await fake.open(`${HTML}/checkout.html`, false);
  const click = async (at: { x: number; y: number }) =>
    holding(page, ['Alt', 'Shift'], async () => {
      await page.mouse.move(at.x, at.y, { steps: 2 });
      await page.mouse.click(at.x, at.y);
    });
  const field = await page.locator('input[name=password]').boundingBox();
  if (!field) throw new Error('no field');
  await click({ x: field.x + 80, y: field.y + 15 });
  await fake.write('Wider.');
  const pin = page.getByRole('button', { name: 'Note N1, Open' });
  await expect(pin).toBeVisible();
  const at = await pin.boundingBox();
  if (!at) throw new Error('no pin');

  // The pin stands on the field's own label.
  const middle = { x: at.x + at.width / 2, y: at.y + at.height / 2 - 4 };
  await click(middle);
  await fake.write('Say what it is for.');
  expect((await fake.note(2)).places[0]?.tag).toBe('label');
  // Without the keys it is a pin again.
  await page.mouse.click(middle.x, middle.y);
  await expect(page.getByRole('button', { name: 'Open note' })).toHaveCount(2);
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
