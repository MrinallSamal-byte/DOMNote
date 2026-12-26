// The small things a person does all day: taking back, correcting, finding, moving out of the way.
import type { Page } from '@playwright/test';
import { draft, place } from '../unit/helpers';
import { expect, test } from './fixtures';
import { HTML } from './harness';
import { openPanel, projectFile } from './panel';

const BUY = 'article:nth-of-type(2) .buy';
const pin = (page: Page, number: number) =>
  page.getByRole('button', { name: new RegExp(`^Note N${number},`) });

async function pick(page: Page, selector: string) {
  await page.locator(selector).click({ modifiers: ['Alt', 'Shift'] });
}

test('a note saved by mistake is taken back, and its number is not used again', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`, false);
  await pick(page, BUY);
  await fake.write('Oops.');
  await expect(pin(page, 1)).toBeVisible();
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(pin(page, 1)).toBeHidden();
  await expect.poll(async () => (await fake.notes()).length).toBe(0);
  await pick(page, BUY);
  await fake.write('Meant this.');
  expect((await fake.notes()).map((n) => [n.number, n.remark])).toEqual([[2, 'Meant this.']]);
});

test('the row of boxes picks the one around, and goes back to where it was', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`, false);
  await pick(page, BUY);
  const boxes = fake.box.getByRole('navigation', { name: 'Which box is meant' });
  await expect(boxes.locator('[aria-current]')).toHaveText('Button');
  await boxes.getByRole('button', { name: 'Card' }).click();
  await expect(fake.box.locator('header strong')).toHaveText('Pro');
  await expect(boxes.locator('[aria-current]')).toHaveText('Card');
  await boxes.getByRole('button', { name: 'Button' }).click();
  await expect(boxes.locator('[aria-current]')).toHaveText('Button');
  // The picture belongs to what is picked now, not to what was picked on the way.
  await boxes.getByRole('button', { name: 'Card' }).click();
  await fake.write('This card.');
  const note = await fake.picture(1);
  expect(note.places[0]?.tag).toBe('article');
  const card = await page.locator('article:nth-of-type(2)').boundingBox();
  expect(fake.outline?.width).toBeCloseTo(card?.width ?? 0, 0);
});

test('the note box shows the picture that goes along, and can try again', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`, false);
  fake.captureError = 'Not allowed just now.';
  await pick(page, BUY);
  const again = fake.box.getByRole('button', { name: 'Take the picture again' });
  await expect(again).toBeVisible();
  fake.captureError = undefined;
  await again.click();
  await expect(fake.box.getByRole('img', { name: /picture that goes with/ })).toBeVisible();
  await fake.write('Bigger.');
  expect((await fake.picture(1)).imageId).toBeTruthy();
});

test('a note without a picture gets one when it is shown on its page', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  fake.captureError = 'Not allowed just now.';
  await pick(page, BUY);
  await fake.write('Bigger.');
  const note = await fake.picture(1);
  expect(note.imageId).toBeUndefined();
  fake.captureError = undefined;
  await fake.send({ type: 'overlay/flash', noteId: note.id, takeNow: false });
  await expect.poll(async () => !!(await fake.note(1)).imageId).toBe(true);
  expect((await fake.note(1)).imageError).toBeUndefined();
});

test('the bar is dragged to another edge and stays there', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  const bar = page.getByRole('toolbar', { name: 'DOMNote' });
  const from = await bar.getByRole('button', { name: /side panel/ }).boundingBox();
  if (!from) throw new Error('no bar');
  await page.mouse.move(from.x + 8, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(120, 40, { steps: 6 });
  await page.mouse.up();
  const top = async () => (await bar.boundingBox())?.y ?? 999;
  await expect.poll(top).toBeLessThan(40);
  // Dragging it opens nothing.
  expect(fake.opened).toEqual([]);
  await expect.poll(() => fake.local.get('settings')).toMatchObject({ dock: 'top left' });
  await page.reload();
  await fake.start(false);
  await expect.poll(top).toBeLessThan(40);
  await bar.getByRole('button', { name: /side panel/ }).click();
  await expect.poll(() => fake.opened.length).toBe(1);
});

test('text half written goes to no other part after a reload', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  await pick(page, 'article:nth-of-type(2) h2');
  await fake.box.getByRole('textbox', { name: 'Your note' }).fill('Half written');
  await expect.poll(() => JSON.stringify([...fake.local.values()])).toContain('Half written');
  // The same place in the page holds another card next time.
  await page.route('**/index.html', async (route) => {
    const answer = await route.fetch();
    const html = (await answer.text()).replace('>Pro<', '>Family<');
    await route.fulfill({ response: answer, body: html });
  });
  await page.reload();
  await fake.start(false);
  await expect(fake.box.getByRole('textbox', { name: 'Your note' })).toHaveValue('Half written');
  await expect(fake.box.locator('header strong')).toHaveText('Whole page');
  await expect(fake.box).toContainText('is not here now');
});

test('pinning another note again does not lose one half written', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  await pick(page, BUY);
  await fake.write('Bigger.');
  await page.locator('article:nth-of-type(2)').evaluate((card) => card.remove());
  await pick(page, 'h1');
  await fake.box.getByRole('textbox', { name: 'Your note' }).fill('Half written');
  await pin(page, 1).click();
  await page.getByRole('button', { name: 'Pick again' }).click();
  await expect(fake.box).toContainText('Save or cancel this note first.');
  await expect(fake.box.getByRole('textbox', { name: 'Your note' })).toHaveValue('Half written');
});

test.describe('side panel', () => {
  test.use({
    viewport: { width: 400, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const steps = (page: Page) => page.getByRole('navigation', { name: 'Steps' });
  const some = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      draft({
        remark: i === 3 ? 'The logo is blurry.' : `Change number ${i + 1}.`,
        places: [place({ selector: `main > div:nth-of-type(${i + 1})` })],
      }),
    );

  test('a deleted note comes back with Undo, and later from Settings', async ({ page }) => {
    await openPanel(page, await projectFile(some(2)));
    const remove = async () => {
      await page.getByRole('button', { name: /N1/ }).click();
      await page.getByRole('button', { name: 'Delete' }).click();
      await expect(steps(page)).toContainText('Notes1');
    };
    await remove();
    await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('main .note')).toHaveCount(2);
    await remove();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Bring back N1' }).click();
    await steps(page).getByRole('button', { name: /Notes/ }).click();
    await expect(page.locator('main .note')).toHaveCount(2);
  });

  test('a note is found by its words', async ({ page }) => {
    await openPanel(page, await projectFile(some(9)));
    await page.getByRole('searchbox', { name: 'Find a note' }).fill('logo BLUR');
    await expect(page.locator('main .note')).toHaveCount(1);
    await expect(page.locator('main .note')).toContainText('The logo is blurry.');
    // The brief is about all of them, whatever is being looked for.
    await expect(page.getByRole('button', { name: 'Make brief (9)' })).toBeVisible();
    await page.getByRole('searchbox', { name: 'Find a note' }).fill('zebra');
    await expect(page.getByText('Nothing fits that.')).toBeVisible();
  });

  test('one note is sent alone, and the rest wait', async ({ page }) => {
    await openPanel(page, await projectFile(some(3)));
    await page.getByRole('button', { name: /N2/ }).click();
    await page.getByRole('button', { name: 'Send only this' }).click();
    await page.getByRole('button', { name: 'Copy for AI' }).click();
    await expect(page.getByRole('status')).toContainText('Copied');
    const brief = await page.evaluate(() => navigator.clipboard.readText());
    expect(brief.match(/^### /gm)).toHaveLength(1);
    expect(brief).toContain('> Change number 2.');
    await steps(page).getByRole('button', { name: /Notes/ }).click();
    await expect(page.getByRole('button', { name: 'Make brief (2)' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Show' }).selectOption('Sent');
    await expect(page.locator('main .note')).toHaveCount(1);
  });

  test('a reply is read as soon as it is pasted', async ({ page }) => {
    await openPanel(page, await projectFile(some(2)));
    await page.getByRole('button', { name: 'Make brief (2)' }).click();
    await page.getByRole('button', { name: 'Copy for AI' }).click();
    await page.getByRole('button', { name: 'Paste the reply' }).click();
    const box = page.getByRole('textbox', { name: "The AI's reply" });
    const paste = async (text: string) => {
      await page.evaluate((t) => navigator.clipboard.writeText(t), text);
      await box.focus();
      await page.keyboard.press('Control+V');
    };
    const id =
      /DN-\w{4}-1/.exec(await page.evaluate(() => navigator.clipboard.readText()))?.[0] ?? '';
    // Text that is no reply is only pasted.
    await paste('Working on it');
    await expect(box).toHaveValue('Working on it');
    await box.fill('');
    const results = [{ id: 'N1', status: 'done', files: ['a.tsx'], summary: 'Did it.' }];
    await paste(`Done.\n\`\`\`domnote-result\n${JSON.stringify({ brief: id, results })}\n\`\`\``);
    await expect(page.getByTestId('tally')).toHaveText('1 of 2 done, 1 missed');
  });

  test('a verdict given by mistake is taken back', async ({ page }) => {
    const reviewed = await projectFile(some(1));
    await openPanel(page, reviewed);
    await page.getByRole('button', { name: 'Make brief (1)' }).click();
    await page.getByRole('button', { name: 'Copy for AI' }).click();
    await page.getByRole('button', { name: 'Paste the reply' }).click();
    await page.getByRole('button', { name: 'Mark by hand' }).click();
    await page.getByRole('button', { name: 'N1 done' }).click();
    await page.getByRole('button', { name: 'Review (1)' }).click();
    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page.getByText('Nothing left to review.')).toBeVisible();
    await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('button', { name: 'Accept' })).toBeVisible();
  });
});
