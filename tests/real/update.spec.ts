// Someone who used an earlier version unzips the new one into the same folder and presses
// reload. Done here with the real builds of those versions, in the same browser profile.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { dropProfile, Loaded, newProfile } from '../ext/extension';

const HTML = 'http://localhost:4100';
const KEYS = { modifiers: ['Alt', 'Shift'] as ('Alt' | 'Shift')[] };
const COUNT = 60;

for (const version of ['0.2.0', '0.3.0']) {
  test(`${COUNT} notes from ${version} are all there after the update`, async () => {
    test.setTimeout(240_000);
    const old = resolve(`.old/${version}/chrome-mv3`);
    test.skip(!existsSync(old), `no build of ${version} here`);
    const folder = mkdtempSync(join(tmpdir(), 'domnote-folder-'));
    const profile = newProfile();
    cpSync(old, folder, { recursive: true });
    try {
      let ext = await Loaded.launch(profile, folder, { guide: true });
      const pages = ['index', 'cart', 'checkout'];
      let made = 0;
      while (made < COUNT) {
        const page = await ext.open(`${HTML}/${pages[(made / 20) % 3]}.html`, false);
        const parts = page.locator(':is(h1, h2, p, button, label, a):visible');
        const count = await parts.count();
        const until = made + 20;
        for (let i = 0; made < until; i++) {
          await parts.nth(i % count).click({ ...KEYS, force: true, position: { x: 4, y: 4 } });
          const box = page.getByRole('dialog', { name: 'New note' });
          const opened = await box.waitFor({ timeout: 2000 }).then(
            () => true,
            () => false,
          );
          // The earlier version could miss a part. Another one will do here.
          if (!opened) continue;
          await box.getByRole('textbox', { name: 'Your note' }).fill(`Old note ${++made}`);
          await box.getByRole('button', { name: 'Save note' }).click();
          await expect(box).toBeHidden();
        }
        await page.close();
      }
      await ext.picture(COUNT);
      const before = await ext.notes();
      expect(before).toHaveLength(COUNT);

      // With Chrome still open, as in the instructions.
      rmSync(folder, { recursive: true });
      cpSync(resolve('.output-test/chrome-mv3'), folder, { recursive: true });
      const now = JSON.parse(readFileSync('package.json', 'utf8')).version as string;
      expect(now).not.toBe(version);
      ext = await ext.reloaded(now);
      expect(await ext.notes()).toEqual(before);
      expect(ext.welcome()).toBeUndefined();
      await expect(ext.panel.locator('main .note')).toHaveCount(COUNT);
      const page = await ext.open(`${HTML}/index.html`, false);
      await expect(page.getByRole('button', { name: /^(Note|\d+ notes)/ }).first()).toBeVisible();
      const here = async () =>
        (await ext.notes()).filter((n) => n.page.routeKey === '/index.html').map((n) => n.attach);
      await expect.poll(async () => new Set(await here())).toEqual(new Set(['attached']));
      // The guide is for people who are new.
      await expect(page.getByRole('region', { name: 'How DOMNote works' })).toBeHidden();
      await page.locator('h1').click(KEYS);
      await ext.write(page, 'New note');
      const after = await ext.notes();
      expect(after.map((n) => n.number)).toEqual(
        Array.from({ length: COUNT + 1 }, (_, i) => i + 1),
      );
      console.log(
        `${version}: ${COUNT} notes and ${before.filter((n) => n.imageId).length} pictures kept`,
      );
      await ext.context.close();
    } finally {
      rmSync(folder, { recursive: true, force: true });
      dropProfile(profile);
    }
  });
}
