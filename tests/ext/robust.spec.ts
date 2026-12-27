// What goes wrong around a note: several tabs at once, Chrome putting the background to sleep,
// and the browser closing in the middle of a sentence.
import { expect, type Page, test } from '@playwright/test';
import { dropProfile, Loaded, newProfile } from './extension';

const HTML = 'http://localhost:4100';
const KEYS = { modifiers: ['Alt', 'Shift'] as ('Alt' | 'Shift')[] };
const BUY = 'article:nth-of-type(2) .buy';

let profile: string;
test.beforeEach(() => {
  profile = newProfile();
});
test.afterEach(() => dropProfile(profile));

const box = (page: Page) => page.getByRole('dialog', { name: 'New note' });

/** As Chrome does by itself after half a minute without work. */
async function stopBackground(ext: Loaded): Promise<void> {
  const browser = ext.context.browser();
  if (!browser) throw new Error('no browser');
  const cdp = await browser.newBrowserCDPSession();
  const find = async () =>
    (await cdp.send('Target.getTargets')).targetInfos.find(
      (t) => t.type === 'service_worker' && t.url.includes(ext.id),
    );
  const target = await find();
  if (!target) throw new Error('no background');
  await cdp.send('Target.closeTarget', { targetId: target.targetId });
  await expect.poll(async () => (await find())?.targetId).not.toBe(target.targetId);
  await cdp.detach();
}

for (const name of ['stuck', 'stuck-halfway']) {
  test(`a page that never finishes loading works like any other: ${name}.html`, async () => {
    const ext = await Loaded.launch(profile);
    const page = await ext.context.newPage();
    await page.goto(`${HTML}/${name}.html`, { waitUntil: 'commit' });
    await expect(page.locator('#offer')).toBeVisible();
    await ext.start(page, false);
    await page.locator('#offer').click(KEYS);
    await ext.write(page, 'Say until when.');
    expect((await ext.picture(1)).imageError).toBeUndefined();
    // It comes back by itself too, although Chrome never says that the page is ready.
    await page.reload({ waitUntil: 'commit' });
    await expect(page.getByRole('button', { name: /Note N1/ })).toBeVisible({ timeout: 15_000 });
    expect((await ext.notes())[0]?.attach).toBe('attached');
    await ext.context.close();
  });
}

test('six tabs at once: every note is kept, and no number is given twice', async () => {
  test.setTimeout(120_000);
  const ext = await Loaded.launch(profile);
  const tabs: Page[] = [];
  for (let i = 0; i < 6; i++) {
    tabs.push(await ext.open(`${HTML}/${i % 2 ? 'cart' : 'index'}.html?tab=${i}`, false));
  }
  for (const [i, tab] of tabs.entries()) {
    await tab.bringToFront();
    await tab.locator('h1').first().click(KEYS);
    await box(tab)
      .getByRole('textbox', { name: 'Your note' })
      .fill(`From tab ${i + 1}`);
  }
  // Saved in the same moment, as far as anyone can.
  await Promise.all(
    tabs.map((tab) => box(tab).getByRole('textbox', { name: 'Your note' }).press('Control+Enter')),
  );
  await expect.poll(async () => (await ext.notes()).length).toBe(6);
  const notes = await ext.notes();
  expect(notes.map((n) => n.number)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(new Set(notes.map((n) => n.remark)).size).toBe(6);
  await ext.context.close();
});

test('the background is put to sleep while a note is being written', async () => {
  const ext = await Loaded.launch(profile);
  const page = await ext.open(`${HTML}/index.html`, false);
  await page.locator(BUY).click(KEYS);
  await box(page).getByRole('textbox', { name: 'Your note' }).fill('Written before the nap.');
  await stopBackground(ext);
  await box(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(box(page)).toBeHidden();
  const note = await ext.picture(1);
  expect(note.remark).toBe('Written before the nap.');
  await stopBackground(ext);
  await page.locator('h1').click(KEYS);
  await ext.write(page, 'And another after it.');
  expect((await ext.notes()).map((n) => n.number)).toEqual([1, 2]);
  await ext.context.close();
});

test('the browser closes in the middle of a sentence, and the words come back', async () => {
  let ext = await Loaded.launch(profile);
  let page = await ext.open(`${HTML}/index.html`, false);
  await page.locator(BUY).click(KEYS);
  await page.keyboard.type('Half a sent');
  // Long enough to be put away, which happens as one types.
  await page.waitForTimeout(1500);
  await ext.context.close();

  ext = await Loaded.launch(profile);
  page = await ext.open(`${HTML}/index.html`, false);
  await expect(box(page).getByRole('textbox', { name: 'Your note' })).toHaveValue('Half a sent');
  await ext.write(page, 'Half a sentence, now whole.');
  expect((await ext.notes())[0]?.places[0]?.tag).toBe('button');
  await ext.context.close();
});
