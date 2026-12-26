// The rest of the way round, in the real extension: the reply, the follow-up, review,
// backup and restore, "Always on", and the release build itself.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { dropProfile, Loaded, newProfile, RELEASE } from './extension';

const HTML = 'http://localhost:4100';

let profile: string;
test.beforeEach(() => {
  profile = newProfile();
});
test.afterEach(() => dropProfile(profile));

test('reply, follow-up, review, backup and restore', async () => {
  test.setTimeout(150_000);
  let ext = await Loaded.launch(profile);
  const panel = () => ext.panel;
  const shop = await ext.open(`${HTML}/index.html`);
  await shop.getByRole('heading', { name: 'Basic' }).click();
  await ext.write(shop, 'Note one.');
  await ext.picture(1);
  await shop.locator('article:nth-of-type(2) .buy').click();
  await ext.write(shop, 'Note two.');
  await ext.picture(2);
  await shop.goto(`${HTML}/cart.html`);
  await expect(shop.getByRole('toolbar', { name: 'DOMNote' })).toBeVisible();
  await shop.getByRole('heading', { name: 'Your cart' }).click();
  await ext.write(shop, 'Note three.');
  await ext.picture(3);

  await panel().bringToFront();
  await panel().getByRole('button', { name: 'Make brief (3)' }).click();
  await panel().getByRole('button', { name: 'Copy for AI' }).click();
  await expect(panel().getByRole('status').filter({ hasText: 'Copied' })).toBeVisible();
  const id = /DN-\w{4}-1/.exec(await ext.clipboard())?.[0] ?? '';
  expect(id).toBeTruthy();

  // The reply leaves out N2.
  await panel().bringToFront();
  await panel().getByRole('button', { name: 'Paste the reply' }).click();
  const reply = JSON.stringify({
    brief: id,
    results: ['N1', 'N3'].map((note) => ({
      id: note,
      status: 'done',
      files: ['a.tsx'],
      summary: 'Changed it.',
    })),
  });
  await panel()
    .getByRole('textbox', { name: "The AI's reply" })
    .fill(`All done!\n\n\`\`\`domnote-result\n${reply}\n\`\`\``);
  await panel().getByRole('button', { name: 'Read reply' }).click();
  await expect(panel().getByTestId('tally')).toHaveText('2 of 3 done, 1 missed');

  // Review the first: a new picture of the page, then accept.
  await panel()
    .getByRole('button', { name: /^Review/ })
    .click();
  await panel().getByRole('button', { name: 'Look at the page' }).click();
  await expect
    .poll(async () => !!(await ext.notes())[0]?.nowImageId, { timeout: 30_000 })
    .toBe(true);
  await panel().bringToFront();
  await expect(panel().getByRole('img', { name: 'N1 now' })).toBeVisible();
  await panel().getByRole('button', { name: 'Accept' }).click();

  await panel()
    .getByRole('button', { name: /^Check/ })
    .click();
  await panel().getByRole('button', { name: 'Reopen all missed (1)' }).click();
  await panel().getByRole('button', { name: 'Make follow-up brief' }).click();
  await panel().getByRole('button', { name: 'Copy for AI' }).click();
  await expect(panel().getByRole('status').filter({ hasText: 'Copied' })).toBeVisible();
  const followUp = await ext.clipboard();
  expect(followUp).toContain(`Follow-up to ${id}.`);
  expect(followUp).toContain('**1 note: N2**');
  expect(followUp).not.toContain('Note one.');

  // Back up, delete, restore.
  const before = await ext.notes();
  await panel().bringToFront();
  await panel().getByRole('button', { name: 'Settings' }).click();
  const download = panel().waitForEvent('download');
  await panel().getByRole('button', { name: 'Back up this project' }).click();
  const backup = readFileSync(await (await download).path());
  await panel().getByRole('button', { name: 'Delete project' }).click();
  await panel()
    .getByRole('button', { name: /Yes, delete 3 notes/ })
    .click();
  await expect.poll(async () => (await ext.notes()).length).toBe(0);
  await panel()
    .getByLabel('Import a project file')
    .setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: backup });
  await expect.poll(async () => (await ext.notes()).length).toBe(3);
  expect(await ext.notes()).toEqual(before);
  await ext.context.close();

  // And it is all still there after a restart, pictures included.
  ext = await Loaded.launch(profile);
  expect(await ext.notes()).toEqual(before);
  await ext.panel.getByRole('button', { name: /N1 Note one/ }).click();
  await expect(ext.panel.getByRole('img', { name: 'Picture taken for N1' })).toBeVisible();
  await ext.context.close();
});

test('a site that is always on gets DOMNote without being asked', async () => {
  const ext = await Loaded.launch(profile);
  const bare = await ext.context.newPage();
  await bare.goto(`${HTML}/index.html`);
  await bare.waitForTimeout(1000);
  await expect(bare.getByRole('toolbar', { name: 'DOMNote' })).toBeHidden();

  const reply = await ext.panel.evaluate(async (url) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
    return chrome.runtime.sendMessage({
      type: 'site/always-on',
      tabId: tab?.id,
      origin: new URL(url).origin,
      on: true,
    });
  }, bare.url());
  expect(reply).toMatchObject({ ok: true });

  const fresh = await ext.context.newPage();
  await fresh.goto(`${HTML}/products.html`);
  await expect(fresh.getByRole('toolbar', { name: 'DOMNote' })).toBeVisible();
  await ext.context.close();
});

test('the release build: sample page to copied brief, with no errors', async () => {
  const ext = await Loaded.launch(profile, RELEASE);
  const errors: string[] = [];
  const watch = (page: typeof ext.panel) => {
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
  };
  watch(ext.panel);
  await ext.panel.reload();
  await expect(
    ext.panel.getByRole('heading', { name: 'Point at it. Say what should change.' }),
  ).toBeVisible();

  const opened = ext.context.waitForEvent('page');
  await ext.panel.getByRole('button', { name: 'Try it on a sample page' }).click();
  const sample = await opened;
  watch(sample);
  // The release build closes its part of the page, so a test cannot look inside it: it is
  // driven by mouse and keys, as a person would.
  await expect(sample.locator('domnote-overlay')).toBeAttached();
  await sample.waitForTimeout(1500);
  await sample.getByRole('heading', { name: 'Pro' }).click({ modifiers: ['Alt', 'Shift'] });
  await sample.waitForTimeout(300);
  await sample.keyboard.type('Practice note.');
  await sample.keyboard.press('Control+Enter');
  // A picture, or the reason there is none: the note is kept either way.
  const note = await ext.picture(1);
  expect(note.remark).toBe('Practice note.');
  console.log(`sample page picture: ${note.imageId ? 'taken' : note.imageError}`);

  await ext.panel.bringToFront();
  await ext.panel.getByRole('button', { name: 'Make brief (1)' }).click();
  await ext.panel.getByRole('button', { name: 'Copy for AI' }).click();
  await expect(ext.panel.getByRole('status')).toContainText('Copied');
  expect(await ext.clipboard()).toContain('> Practice note.');
  expect(errors).toEqual([]);
  await ext.context.close();
});
