// Heavy use: a long session, a thousand notes, and storage that runs full.

import { writeFileSync } from 'node:fs';
import { draft, place } from '../unit/helpers';
import { expect, test } from './fixtures';
import { HTML } from './harness';
import { openPanel, projectFile } from './panel';

const BUY = 'article:nth-of-type(2) .buy';
const KEYS = { modifiers: ['Alt', 'Shift'] as ('Alt' | 'Shift')[] };

test('a long session does not eat up memory', async ({ fake, page }) => {
  test.setTimeout(180_000);
  await fake.open(`${HTML}/index.html`, false);
  const cdp = await page.context().newCDPSession(page);
  const measure = async () => {
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    await page.waitForTimeout(200);
    const { metrics } = await cdp.send('Performance.getMetrics');
    const of = (name: string) => metrics.find((m) => m.name === name)?.value ?? 0;
    return {
      heap: of('JSHeapUsedSize') / 1e6,
      nodes: of('Nodes'),
      listeners: of('JSEventListeners'),
    };
  };
  await cdp.send('Performance.enable');
  const round = async (times: number) => {
    for (let i = 0; i < times; i++) {
      await page.mouse.move(100 + ((i * 97) % 900), 120 + ((i * 53) % 500));
      await page.locator(i % 2 ? 'h1' : BUY).click(KEYS);
      await fake.box.getByRole('textbox', { name: 'Your note' }).fill('Half a thought');
      if (i % 5 === 0) {
        await fake.box.getByRole('button', { name: 'More' }).click();
        await page.keyboard.press('Escape');
      }
      await fake.box.getByRole('button', { name: 'Cancel' }).click();
      await expect(fake.box).toBeHidden();
    }
  };
  await round(30);
  const before = await measure();
  await round(120);
  const after = await measure();
  console.log(
    `after 120 more picks: ${(after.heap - before.heap).toFixed(1)} MB, ${after.nodes - before.nodes} nodes, ${after.listeners - before.listeners} listeners`,
  );
  expect(after.heap - before.heap).toBeLessThan(4);
  expect(after.nodes - before.nodes).toBeLessThan(400);
  expect(after.listeners - before.listeners).toBeLessThan(60);
});

test('the note is kept when storage is full, and says what is missing', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`, false);
  const full = () => Promise.reject(new DOMException('full', 'QuotaExceededError'));
  const { putPending, createNote } = fake.store;
  fake.store.putPending = full;
  await page.locator(BUY).click(KEYS);
  await expect(fake.box).toContainText('Storage is full, so the picture was not kept.');
  await fake.write('Kept anyway.');
  const note = await fake.picture(1);
  expect([note.remark, note.imageError]).toEqual([
    'Kept anyway.',
    'Storage is full, so the picture was not kept.',
  ]);

  // Not even room for words: they stay in the box, to be saved once there is room again.
  fake.store.createNote = full as typeof createNote;
  await page.locator('h1').click(KEYS);
  await fake.box.getByRole('textbox', { name: 'Your note' }).fill('Not lost.');
  await fake.box.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(fake.box.getByRole('alert')).toContainText('Your text is still here');
  await expect(fake.box.getByRole('textbox', { name: 'Your note' })).toHaveValue('Not lost.');
  fake.store.createNote = createNote;
  fake.store.putPending = putPending;
  await fake.box.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(fake.box).toBeHidden();
  expect((await fake.notes()).map((n) => n.remark)).toEqual(['Kept anyway.', 'Not lost.']);
});

test.describe('side panel', () => {
  test.use({
    viewport: { width: 400, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });

  test('a thousand notes with pictures: found, handed over, backed up and restored', async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    const COUNT = 1000;
    // As large as real pictures are, and impossible to press together, as those are.
    const picture = crypto.getRandomValues(new Uint8Array(60_000));
    const drafts = Array.from({ length: COUNT }, (_, i) =>
      draft({
        remark: `Remark ${i + 1}: ${'make this part of the page clearer. '.repeat(1 + (i % 4))}`,
        page: {
          url: `http://localhost:3000/page-${i % 60}`,
          origin: 'http://localhost:3000',
          routeKey: `/page-${i % 60}`,
          title: `Page ${i % 60}`,
        },
        places: [place({ selector: `main > div:nth-of-type(${i + 1})` })],
      }),
    );
    const file = testInfo.outputPath('notes.zip');
    writeFileSync(file, await projectFile(drafts, { picture: picture.buffer }));
    const took: Record<string, number> = {};
    const timed = async (name: string, work: () => Promise<unknown>) => {
      const from = Date.now();
      await work();
      took[name] = Date.now() - from;
    };
    await timed('import', () => openPanel(page, file));
    await expect(page.locator('main .note')).toHaveCount(COUNT);
    await timed('search', async () => {
      await page.getByRole('searchbox', { name: 'Find a note' }).fill('Remark 777:');
      await expect(page.locator('main .note')).toHaveCount(1);
    });
    await page.getByRole('searchbox', { name: 'Find a note' }).fill('');

    await page.getByRole('button', { name: 'Settings' }).click();
    const download = page.waitForEvent('download');
    let path = '';
    await timed('backup', async () => {
      await page.getByRole('button', { name: 'Back up this project' }).click();
      path = await (await download).path();
    });

    await page
      .getByRole('button', { name: 'Notes', exact: true })
      .or(page.getByRole('button', { name: 'Settings' }))
      .first()
      .click();
    await timed('copy', async () => {
      await page.getByRole('button', { name: `Copy ${COUNT} notes for AI` }).click();
      await expect(page.locator('.toast')).toContainText('Copied part 1 of');
    });
    // Every note is in exactly one part, and each part can be copied.
    const parts = page.getByRole('button', { name: /^Copy part \d+ of \d+$/ });
    const seen: number[] = [];
    for (let i = 0; i < (await parts.count()); i++) {
      await parts.nth(i).click();
      await expect(page.locator('.toast')).toContainText(`Copied part ${i + 1} of`);
      const text = await page.evaluate(() => navigator.clipboard.readText());
      seen.push(...[...text.matchAll(/^### N(\d+) · /gm)].map((m) => Number(m[1])));
    }
    expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: COUNT }, (_, i) => i + 1));

    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByText('This project', { exact: true }).click();
    await page.getByRole('button', { name: 'Delete project' }).click();
    await page.getByRole('button', { name: `Yes, delete ${COUNT} notes` }).click();
    await expect(page.getByRole('heading', { name: 'Point at it.' })).toBeVisible();
    await timed('restore', async () => {
      await page.getByLabel('Import a project file').setInputFiles(path);
      await expect(page.locator('main .note')).toHaveCount(COUNT, { timeout: 60_000 });
    });
    console.log(`1000 notes, 60 MB of pictures: ${JSON.stringify(took)} ms`);
    expect(took.search).toBeLessThan(3000);
    expect(took.copy).toBeLessThan(10_000);
  });
});
