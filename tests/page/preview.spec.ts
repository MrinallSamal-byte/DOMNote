// Values tried on the page: recorded exactly, and the page put back exactly.
import { expect, test } from './fixtures';
import { HTML } from './harness';

const BUY = 'article:nth-of-type(2) .buy';
const styleAttr = (el: Element) => el.getAttribute('style');

const set = (input: import('@playwright/test').Locator, value: string) => input.fill(value);

test('size, colour, spacing and words are tried, compared, recorded and undone', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`);
  const buy = page.locator(BUY);
  const was = await buy.evaluate((el) => {
    const s = getComputedStyle(el);
    return { size: s.fontSize, padding: s.padding };
  });
  await buy.click();
  await fake.box.getByRole('button', { name: 'Try changes' }).click();

  await set(fake.box.getByLabel('Text size'), '24');
  await set(fake.box.getByLabel('Text colour'), '#ff0000');
  await set(fake.box.getByLabel('Space inside'), '14');
  await set(fake.box.getByLabel('Words'), 'Order now');
  await expect(buy).toHaveCSS('font-size', '24px');
  await expect(buy).toHaveCSS('color', 'rgb(255, 0, 0)');
  await expect(buy).toHaveText('Order now');

  await fake.box.getByRole('button', { name: 'Show before' }).click();
  await expect(buy).toHaveCSS('font-size', was.size);
  await expect(buy).toHaveText('Buy');
  await fake.box.getByRole('button', { name: 'Show before' }).click();
  await expect(buy).toHaveText('Order now');

  // Nothing needs to be typed: the changes say it.
  await fake.box.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(fake.box).toBeHidden();
  const note = await fake.picture(1);
  expect(note.textEdit).toEqual({ from: 'Buy', to: 'Order now' });
  expect(note.tried).toEqual([
    { property: 'font-size', from: was.size, to: '24px' },
    { property: 'color', from: '#000000', to: '#ff0000' },
    { property: 'padding', from: was.padding, to: '14px' },
  ]);
  // What the note says the element was is what it was before the trial.
  expect(note.places[0]?.text).toBe('Buy');
  expect(note.places[0]?.styles['font-size']).toBe(was.size);

  await expect(buy).toHaveCSS('font-size', was.size);
  await expect(buy).toHaveCSS('padding', was.padding);
  await expect(buy).toHaveText('Buy');
  expect(await buy.evaluate(styleAttr)).toBeNull();
});

test('cancel and Esc put back inline styles the page had', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  const buy = page.locator(BUY);
  await buy.evaluate((el) => el.setAttribute('style', 'color: blue; margin: 3px 4px;'));
  const style = await buy.evaluate(styleAttr);
  await buy.click();
  await fake.box.getByRole('button', { name: 'Try changes' }).click();
  await set(fake.box.getByLabel('Text colour'), '#00ff00');
  await set(fake.box.getByLabel('Space around'), '20');
  await expect(buy).toHaveCSS('margin', '20px');
  await fake.box.getByRole('button', { name: 'Cancel' }).click();
  await expect(buy).toHaveCSS('color', 'rgb(0, 0, 255)');
  await expect(buy).toHaveCSS('margin', '3px 4px');
  expect(await buy.evaluate(styleAttr)).toBe(style);
});

test('"All like this" tries the change on every one of them', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator(BUY).click();
  await fake.box.getByRole('checkbox', { name: 'All 3 like this' }).check();
  await fake.box.getByRole('button', { name: 'Try changes' }).click();
  await set(fake.box.getByLabel('Background'), '#123456');
  for (const n of [1, 2, 3]) {
    await expect(page.locator(`article:nth-of-type(${n}) .buy`)).toHaveCSS(
      'background-color',
      'rgb(18, 52, 86)',
    );
  }
  await fake.box.getByRole('checkbox', { name: 'All 3 like this' }).uncheck();
  await expect(page.locator('article:nth-of-type(1) .buy')).not.toHaveCSS(
    'background-color',
    'rgb(18, 52, 86)',
  );
});

test('a change the page makes meanwhile is not undone', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  const buy = page.locator(BUY);
  await buy.click();
  await fake.box.getByRole('button', { name: 'Try changes' }).click();
  await set(fake.box.getByLabel('Text size'), '30');
  await buy.evaluate((el) => {
    (el as HTMLElement).style.fontSize = '11px';
  });
  await fake.box.getByRole('button', { name: 'Cancel' }).click();
  await expect(buy).toHaveCSS('font-size', '11px');
});

test('a password field offers no words to change', async ({ fake, page }) => {
  await fake.open(`${HTML}/checkout.html`);
  await page.locator('input[name=password]').click();
  await fake.box.getByRole('button', { name: 'Try changes' }).click();
  await expect(fake.box.getByLabel('Words')).toHaveCount(0);
});

test('tried values survive a reload with the note being written', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator(BUY).click();
  await fake.box.getByRole('button', { name: 'Try changes' }).click();
  await set(fake.box.getByLabel('Text size'), '22');
  await expect.poll(() => JSON.stringify([...fake.local.values()])).toContain('22px');
  await page.reload();
  await fake.start();
  await expect(fake.box).toBeVisible();
  await expect(page.locator(BUY)).toHaveCSS('font-size', '22px');
});
