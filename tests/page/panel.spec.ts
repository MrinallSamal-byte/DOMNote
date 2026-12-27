import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { draft, place } from '../unit/helpers';
import { openPanel, PANEL, pressMenu, projectFile } from './panel';

test.use({
  permissions: ['clipboard-read', 'clipboard-write'],
  viewport: { width: 420, height: 900 },
});

const page3000 = (path: string) => ({
  url: `http://localhost:3000${path}`,
  origin: 'http://localhost:3000',
  routeKey: path,
  title: 'Shop',
});

const twelve = () =>
  Array.from({ length: 12 }, (_, i) =>
    draft({
      remark: `Change number ${i + 1}.`,
      page: page3000(['/', '/pricing', '/about'][i % 3] ?? '/'),
      places: [place({ selector: `main > div:nth-of-type(${i + 1})` })],
    }),
  );

// A 1x1 WebP picture.
const WEBP = Uint8Array.from(
  Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64'),
).buffer;

const reply = (brief: string, ids: number[]) =>
  `Done! Here is the block.\n\n\`\`\`domnote-result\n${JSON.stringify({
    brief,
    results: ids.map((n) => ({
      id: `N${n}`,
      status: 'done',
      files: ['src/a.tsx'],
      summary: `Did ${n}.`,
    })),
  })}\n\`\`\``;

test('the first screen says how to start, and leaves the rest to the guide on the page', async ({
  page,
}) => {
  await openPanel(page);
  await expect(
    page.getByRole('heading', { name: 'Point at it. Say what should change.' }),
  ).toBeVisible();
  await expect(page.getByRole('main')).toContainText('click the DOMNote icon');
  await expect(page.getByRole('main')).toContainText('A short guide on the page');
  await expect(page.getByRole('button', { name: 'Try it on a sample page' })).toBeVisible();
});

test('12 notes go out, a reply leaves out N9, and the follow-up holds exactly N9', async ({
  page,
}) => {
  await openPanel(page, await projectFile(twelve()));
  await page.getByRole('button', { name: 'Copy 12 notes for AI' }).click();
  await expect(page.getByRole('status')).toContainText('Copied');
  const brief = await page.evaluate(() => navigator.clipboard.readText());
  const id = /# DOMNote brief (DN-\w{4}-1): 12 notes/.exec(brief)?.[1] ?? '';
  expect(id).not.toBe('');
  for (let n = 1; n <= 12; n++) expect(brief).toContain(`> Change number ${n}.`);

  await page
    .getByRole('textbox', { name: "The AI's reply" })
    .fill(reply(id, [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12]));
  await page.getByRole('button', { name: 'Read reply' }).click();
  await expect(page.getByTestId('tally')).toHaveText('11 of 12 done, 1 missed');
  // Missed comes first.
  await expect(page.locator('main h3').first()).toHaveText('Missed · 1');

  await page.getByRole('button', { name: 'Review 11' }).click();
  for (let left = 11; left > 0; left--) {
    await expect(page.getByText(`${left} left`)).toBeVisible();
    await page.getByRole('button', { name: 'Accept' }).click();
  }
  // One press reopens what was missed and copies it.
  await page.getByRole('button', { name: 'Copy 1 note for AI again' }).click();
  await expect(page.getByRole('status')).toContainText('Copied 1 note');
  const followUp = await page.evaluate(() => navigator.clipboard.readText());
  expect(followUp).toContain('1 note for "');
  expect(followUp).toContain(`Follow-up to ${id}.`);
  expect(followUp).toContain('**1 note: N9**');
  expect(followUp.match(/^### /gm)).toHaveLength(1);
  expect(followUp).toContain('- **Last time:** missed: the reply had no entry for it');
});

test('review: accept one, say what is still wrong on another', async ({ page }) => {
  await openPanel(page, await projectFile(twelve().slice(0, 2)));
  await page.getByRole('button', { name: 'Copy 2 notes for AI' }).click();
  await expect(page.getByRole('status')).toContainText('Copied');
  const id =
    /DN-\w{4}-1/.exec(await page.evaluate(() => navigator.clipboard.readText()))?.[0] ?? '';
  await page.getByRole('textbox', { name: "The AI's reply" }).fill(reply(id, [1, 2]));
  await page.getByRole('button', { name: 'Read reply' }).click();
  await page.getByRole('button', { name: 'Review 2' }).click();
  await expect(page.getByText('Did 1.')).toBeVisible();
  await page.getByRole('button', { name: 'Look at the page' }).click();
  expect(
    await page.evaluate(() =>
      (window as unknown as { __sent: { type: string }[] }).__sent.map((m) => m.type),
    ),
  ).toContain('page/goto');
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText('Did 2.')).toBeVisible();
  await page.getByRole('textbox', { name: 'What is still wrong' }).fill('Still too small.');
  await page.getByRole('button', { name: 'Still wrong' }).click();
  await expect(page.getByText('All reviewed')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy 1 note for AI again' })).toBeVisible();
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await pressMenu(page, 'Other ways to send', 'Choose notes');
  await page.getByText('Read the text first').click();
  await expect(page.locator('pre')).toContainText('> Still too small.');
  await expect(page.locator('pre')).not.toContainText('> Change number 1.');
});

test('a reply for another brief is refused, and unreadable text offers marking by hand', async ({
  page,
}) => {
  await openPanel(page, await projectFile(twelve().slice(0, 2)));
  await page.getByRole('button', { name: 'Copy 2 notes for AI' }).click();
  const box = page.getByRole('textbox', { name: "The AI's reply" });
  await box.fill(reply('DN-ZZZZ-9', [1]));
  await page.getByRole('button', { name: 'Read reply' }).click();
  await expect(page.getByRole('alert')).toContainText('DOMNote has no brief called DN-ZZZZ-9');
  await box.fill('All done, promise!');
  await page.getByRole('button', { name: 'Read reply' }).click();
  await expect(page.getByRole('alert')).toContainText('No result block');
  await page.getByRole('button', { name: 'N1 done' }).click();
  await expect(page.getByTestId('tally')).toHaveText('1 of 2 done, 1 with no reply yet');
});

test('the package holds the brief, the notes and only the pictures that were kept', async ({
  page,
}) => {
  await openPanel(page, await projectFile(twelve().slice(0, 3), { picture: WEBP }));
  await pressMenu(page, 'Other ways to send', 'Send pictures too');
  await page.getByRole('checkbox', { name: 'Send the picture for N2' }).uncheck();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save 3 notes' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^domnote-shop-DN-\w{4}-1\.zip$/);
  const files = unzipSync(readFileSync(await file.path()));
  expect(Object.keys(files).sort()).toEqual([
    'brief.md',
    'notes.json',
    'screenshots/N1.webp',
    'screenshots/N3.webp',
  ]);
  const brief = strFromU8(files['brief.md'] as Uint8Array);
  expect(brief).toContain('screenshots/N1.webp');
  expect(brief).not.toContain('screenshots/N2.webp');
  const json = JSON.parse(strFromU8(files['notes.json'] as Uint8Array)) as {
    format: string;
    kind: string;
    notes: unknown[];
  };
  expect([json.format, json.kind, json.notes.length]).toEqual(['domnote', 'brief', 3]);
});

test('two notes on the same element are pointed out before the brief', async ({ page }) => {
  await openPanel(
    page,
    await projectFile([draft({ remark: 'Make it red.' }), draft({ remark: 'Make it blue.' })]),
  );
  await expect(page.getByRole('note')).toContainText('N1 and N2 are about the same part.');
});

test('editing a sent note reopens it, and deleting leaves its number unused', async ({ page }) => {
  await openPanel(page, await projectFile(twelve().slice(0, 2)));
  await page.getByRole('button', { name: 'Copy 2 notes for AI' }).click();
  await expect(page.getByRole('status')).toContainText('Copied');
  await page.getByRole('button', { name: /^Notes/ }).click();
  await page.getByRole('button', { name: /N1 ?Change number 1/ }).click();
  await page.getByRole('textbox', { name: 'Your note' }).fill('Something else.');
  await expect(page.getByText('Saving a change reopens it')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('main .status').first()).toHaveText('Reopened');
  await pressMenu(page, 'More', 'Delete');
  await expect(page.locator('main .note')).toHaveCount(1);
  await expect(page.locator('main .note').getByRole('img', { name: 'N2' })).toBeVisible();
});

test('back up, delete, import again: the same notes, and nothing twice', async ({ page }) => {
  await openPanel(page, await projectFile(twelve().slice(0, 3), { picture: WEBP }));
  await page.getByRole('button', { name: 'Settings' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Back up this project' }).click();
  const backup = readFileSync(await (await download).path());
  await page.getByText('This project', { exact: true }).click();
  await page.getByRole('button', { name: 'Delete project' }).click();
  await page.getByRole('button', { name: 'Yes, delete 3 notes' }).click();
  await expect(
    page.getByRole('heading', { name: 'Point at it. Say what should change.' }),
  ).toBeVisible();
  const choose = () =>
    page
      .getByLabel('Import a project file')
      .setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: backup });
  await choose();
  await expect(page.locator('main .note')).toHaveCount(3);
  await expect(page.locator('canvas.thumb')).toHaveCount(3);
  await page.getByRole('button', { name: 'Settings' }).click();
  await choose();
  await expect(page.getByRole('status')).toContainText('already here');
  await expect(page.locator('main .note')).toHaveCount(3);
});

test('a site that is not local says who the brief is for', async ({ page }) => {
  const live = draft({
    page: {
      url: 'https://shop.example/',
      origin: 'https://shop.example',
      routeKey: '/',
      title: 'Live',
    },
  });
  await openPanel(page, await projectFile([live]));
  await expect(page.getByText("DOMNote can't change this site.")).toBeVisible();
});

test('the panel never turns page or agent text into markup', async ({ page }) => {
  const nasty = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>';
  await openPanel(
    page,
    await projectFile([draft({ remark: nasty, places: [place({ label: nasty })] })]),
  );
  await page.getByRole('button', { name: /N1/ }).click();
  await expect(page.getByText(nasty).first()).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
  ).toBeUndefined();
  expect(page.url()).toBe(PANEL);
});

test('pictures can follow a brief that was already copied', async ({ page }) => {
  await openPanel(page, await projectFile(twelve().slice(0, 2), { picture: WEBP }));
  await page.getByRole('button', { name: 'Copy 2 notes for AI' }).click();
  await expect(page.getByRole('status')).toContainText('Copied 2 notes');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.match(/Screenshot:\*\* available on request/g)).toHaveLength(2);
  await pressMenu(page, 'More', 'Send pictures too');
  await page.getByRole('checkbox', { name: 'Send the picture for N1' }).uncheck();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save 2 notes' }).click();
  const files = unzipSync(readFileSync(await (await download).path()));
  expect(Object.keys(files).sort()).toEqual(['brief.md', 'notes.json', 'screenshots/N2.webp']);
  // The same brief under the same name; only the line about that picture differs.
  const [before, after] = [copied, strFromU8(files['brief.md'] as Uint8Array)].map((t) =>
    t.split('\n'),
  );
  const changed = after?.filter((line, i) => line !== before?.[i]);
  expect(changed).toEqual(['- **Screenshot:** screenshots/N2.webp']);
});

test('Review on the notes goes through every brief that has answers', async ({ page }) => {
  await openPanel(page, await projectFile(twelve().slice(0, 2)));
  for (const n of [1, 2]) {
    await page.getByRole('button', { name: new RegExp(`N${n} ?Change number`) }).click();
    await pressMenu(page, 'More', 'Copy only this for AI');
    await expect(page.getByRole('status')).toContainText('Copied 1 note');
    await expect(page.getByRole('textbox', { name: "The AI's reply" })).toBeVisible();
    const id = /DN-\w{4}-\d/.exec(await page.evaluate(() => navigator.clipboard.readText()))?.[0];
    await page.getByRole('textbox', { name: "The AI's reply" }).fill(reply(id ?? '', [n]));
    await page.getByRole('button', { name: 'Read reply' }).click();
    await expect(page.getByTestId('tally')).toHaveText('1 of 1 done');
    await page.getByRole('button', { name: 'Notes', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Review 2' }).click();
  await expect(page.getByText('Did 1.')).toBeVisible();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByText('Did 2.')).toBeVisible();
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText('Did 1.')).toBeVisible();
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText('Everything is settled.')).toBeVisible();
  // Settled notes step aside, but a look is one press away.
  await page.getByRole('button', { name: 'Back to the notes' }).click();
  await expect(page.locator('main .note').first()).toBeHidden();
  await page.getByText('Accepted · 2').click();
  await expect(page.locator('main .note')).toHaveCount(2);
});

test('a small menu closes on Esc and on a click elsewhere, and does nothing then', async ({
  page,
}) => {
  await openPanel(page, await projectFile(twelve().slice(0, 1)));
  const button = page.getByRole('button', { name: 'Other ways to send' });
  await button.click();
  await expect(page.getByRole('menuitem', { name: 'Choose notes' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: /Send pictures too/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(button).toBeFocused();
  await button.click();
  await page.mouse.click(200, 400);
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(page.locator('main .note')).toHaveCount(1);
});
