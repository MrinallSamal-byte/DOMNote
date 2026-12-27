// The guide over the page: for new users only, one hint at a time, in step with what they do.
import type { Page } from '@playwright/test';
import { draft } from '../unit/helpers';
import { expect, test } from './fixtures';
import { type Fake, HTML } from './harness';
import { openPanel, projectFile } from './panel';

const BUY = 'article:nth-of-type(2) .buy';
const guide = (page: Page) => page.getByRole('region', { name: 'How DOMNote works' });

async function fresh(fake: Fake, settings: object = {}) {
  fake.local.set('settings', settings);
  await fake.open(`${HTML}/index.html`, false);
}
const saved = (fake: Fake) => fake.local.get('settings');

test('each hint gives way to the next as the step is done, and it ends in the panel', async ({
  fake,
  page,
}) => {
  await fresh(fake);
  await expect(guide(page)).toContainText('Hold Alt+Shift and move the mouse');
  await expect(guide(page)).toContainText('1 of 4');
  // Said once: the toolbar does not repeat it.
  await expect(page.getByRole('toolbar')).not.toContainText('Hold');

  await page.keyboard.down('Alt');
  await page.keyboard.down('Shift');
  await expect(guide(page)).toContainText('Keep holding, and click');
  await expect(page.getByRole('toolbar')).toHaveText('');
  // Let go too early, and it says again how to start.
  await page.keyboard.up('Shift');
  await expect(guide(page)).toContainText('Hold Alt+Shift');
  await page.keyboard.down('Shift');
  await page.locator(BUY).click();
  await page.keyboard.up('Shift');
  await page.keyboard.up('Alt');

  await expect(fake.box.getByText('Say what should change, in your own words.')).toBeVisible();
  await expect(guide(page)).toContainText('3 of 4');
  await expect(guide(page)).toHaveCount(1);
  await fake.write('Bigger.');

  await expect(guide(page)).toContainText('copy it all for your AI');
  // The mark stands in the sentence, not on a line of its own.
  const mark = await guide(page).locator('.logo').boundingBox();
  const words = await guide(page).locator('p').boundingBox();
  expect((words?.height ?? 0) / 20).toBeLessThanOrEqual(3.2);
  expect(mark?.x ?? 0).toBeGreaterThan((words?.x ?? 0) + 20);
  // Still there on the next page, until it has been seen.
  await expect.poll(() => saved(fake)).toMatchObject({ guide: 'last' });
  await page.goto(`${HTML}/cart.html`);
  await fake.start(false);
  await expect(guide(page)).toContainText('4 of 4');
  await page.getByRole('button', { name: /Open the DOMNote side panel/ }).click();
  await expect(guide(page)).toBeHidden();
  await expect.poll(() => saved(fake)).toMatchObject({ guide: 'done' });
  await page.reload();
  await fake.start(false);
  await expect(guide(page)).toBeHidden();
});

test('it can be skipped at each step, and stays away', async ({ fake, page }) => {
  const steps: (() => Promise<void>)[] = [
    async () => undefined,
    async () => {
      await page.keyboard.down('Alt');
      await page.keyboard.down('Shift');
    },
    async () => {
      await page.locator(BUY).click({ modifiers: ['Alt', 'Shift'] });
    },
  ];
  for (const step of steps) {
    await fresh(fake);
    await step();
    await guide(page).getByRole('button', { name: 'Skip the guide' }).click();
    await page.keyboard.up('Shift');
    await page.keyboard.up('Alt');
    await expect(guide(page)).toBeHidden();
    await expect.poll(() => saved(fake)).toMatchObject({ guide: 'done' });
    await page.reload();
    await fake.start(false);
    await expect(page.getByRole('toolbar')).toBeVisible();
    await expect(guide(page)).toBeHidden();
    fake.local.clear();
  }
});

test('skipping is possible with the keyboard alone', async ({ fake, page }) => {
  await fresh(fake);
  const skip = guide(page).getByRole('button', { name: 'Skip the guide' });
  for (let i = 0; i < 60 && !(await skip.evaluate((el) => el.matches(':focus'))); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(guide(page)).toBeHidden();
});

test('someone with notes does not get it by itself, but can ask for it', async ({ fake, page }) => {
  await fake.store.createNote(
    draft({
      page: { url: `${HTML}/index.html`, origin: HTML, routeKey: '/index.html', title: 'Shop' },
    }),
  );
  // As an earlier version left the settings: nothing in them about a guide.
  await fresh(fake, { hold: 'alt+shift', keepPicking: false, dock: 'bottom middle' });
  await expect(page.getByRole('toolbar')).toBeVisible();
  await expect(guide(page)).toBeHidden();

  fake.local.set('settings', { guide: 'again' });
  await fake.send({ type: 'overlay/refresh' });
  await expect(guide(page)).toContainText('1 of 4');
  await page.locator(BUY).click({ modifiers: ['Alt', 'Shift'] });
  await expect(guide(page)).toContainText('3 of 4');
  await fake.write('Bigger.');
  await guide(page).getByRole('button', { name: 'Got it' }).click();
  await expect.poll(() => saved(fake)).toMatchObject({ guide: 'done' });
});

test('it names the chosen keys, and none where picking needs none', async ({ fake, page }) => {
  await fresh(fake, { hold: 'ctrl+shift' });
  await expect(guide(page)).toContainText('Hold Ctrl+Shift and move');
  await guide(page).getByRole('button', { name: 'Skip the guide' }).click();
  await fresh(fake, { keepPicking: true });
  await expect(guide(page)).toContainText('Click what you want changed.');
});

test.describe('on a Mac', () => {
  test('it names the keys as they are printed there', async ({ fake, page }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }),
    );
    await fresh(fake);
    await expect(guide(page)).toContainText('Hold Option+Shift and move');
  });
});

test('the page works under the hint', async ({ fake, page }) => {
  await fresh(fake);
  const at = await guide(page).boundingBox();
  if (!at) throw new Error('no guide');
  // A button of the page right under the words of the hint.
  await page.evaluate(
    ([x, y]) => {
      const button = document.createElement('button');
      button.id = 'under';
      button.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:120px;height:30px`;
      button.onclick = () => button.setAttribute('data-pressed', 'yes');
      document.body.append(button);
    },
    [at.x + 10, at.y + 8] as const,
  );
  await page.mouse.click(at.x + 40, at.y + 20);
  await expect(page.locator('#under')).toHaveAttribute('data-pressed', 'yes');
});

for (const dock of ['bottom left', 'bottom right', 'top left', 'top middle', 'top right']) {
  test(`it stays beside a toolbar at the ${dock}, inside the window`, async ({ fake, page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await fresh(fake, { dock });
    const hint = await guide(page).boundingBox();
    const bar = await page.getByRole('toolbar').boundingBox();
    if (!hint || !bar) throw new Error('nothing there');
    const gap = dock.startsWith('top') ? hint.y - bar.y - bar.height : bar.y - hint.y - hint.height;
    expect(gap).toBeGreaterThan(4);
    expect(gap).toBeLessThan(20);
    expect(hint.x).toBeGreaterThanOrEqual(0);
    expect(hint.x + hint.width).toBeLessThanOrEqual(360);
  });
}

test.describe('side panel', () => {
  test('the guide can be asked for again in Settings', async ({ page }) => {
    await openPanel(page, await projectFile([draft()]));
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Show the guide again' }).click();
    await expect(page.getByRole('status')).toContainText('The guide starts on');
    const kept = await page.evaluate(() => chrome.storage.local.get('settings'));
    expect(kept.settings).toMatchObject({ guide: 'again', hold: 'alt+shift' });
  });
});
