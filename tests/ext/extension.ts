// Loads the real, packaged extension, as https://playwright.dev/docs/chrome-extensions shows.
// The toolbar icon cannot be pressed from a test, so the test build has a message for that.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type BrowserContext, chromium, expect, type Page } from '@playwright/test';
import type { Note } from '../../src/core/schema';

const BUILD = resolve('.output-test/chrome-mv3');
export const RELEASE = resolve('.output/chrome-mv3');

export class Loaded {
  private constructor(
    readonly context: BrowserContext,
    readonly id: string,
    readonly panel: Page,
  ) {}

  /** The guide for new users is put away, unless the test is about it. */
  static async launch(
    profile: string,
    build = BUILD,
    options: { guide?: boolean } = {},
  ): Promise<Loaded> {
    const first = !existsSync(join(profile, 'Default'));
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      viewport: { width: 1000, height: 700 },
      args: [`--disable-extensions-except=${build}`, `--load-extension=${build}`],
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const id = new URL(worker.url()).host;
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${id}/sidepanel.html`);
    const loaded = new Loaded(context, id, panel);
    if (!options.guide) await loaded.settleIn(first);
    return loaded;
  }

  /** Presses the round arrow on the extension's card at chrome://extensions. */
  async reloaded(version: string): Promise<Loaded> {
    const list = await this.context.newPage();
    await list.goto('chrome://extensions');
    type Info = { state: string; version: string };
    // Everyone who loads an unzipped folder has "Developer mode" on. Without it Chrome would
    // switch the extension off at the reload.
    await list.evaluate((id) => {
      const { developerPrivate } = chrome as unknown as {
        developerPrivate: {
          updateProfileConfiguration: (update: object) => Promise<void>;
          reload: (id: string, options: object) => Promise<unknown>;
        };
      };
      void developerPrivate
        .updateProfileConfiguration({ inDeveloperMode: true })
        .then(() => developerPrivate.reload(id, { failQuietly: true }));
    }, this.id);
    const info = () =>
      list.evaluate((id) => {
        const { developerPrivate } = chrome as unknown as {
          developerPrivate: { getExtensionInfo: (id: string) => Promise<Info> };
        };
        return developerPrivate
          .getExtensionInfo(id)
          .then(({ state, version }) => `${state} ${version}`)
          .catch((error: unknown) => String(error));
      }, this.id);
    await expect.poll(info, { timeout: 20_000 }).toBe(`ENABLED ${version}`);
    await list.close();
    const panel = await this.context.newPage();
    await panel.goto(`chrome-extension://${this.id}/sidepanel.html`);
    return new Loaded(this.context, this.id, panel);
  }

  /** The page that opens after installing. */
  welcome = (): Page | undefined =>
    this.context.pages().find((page) => page.url().endsWith('/sample.html'));

  /** Puts away what is there for new users, which has a test of its own. */
  private async settleIn(first: boolean): Promise<void> {
    if (first) await expect.poll(() => !!this.welcome(), { timeout: 10_000 }).toBe(true);
    await this.welcome()?.close();
    await this.panel.evaluate(async () => {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...(settings ?? {}), guide: 'done' } });
    });
    await this.panel.bringToFront();
  }

  /** Opens a page and starts DOMNote on it, as the icon click would. */
  async open(url: string, picking = true): Promise<Page> {
    const page = await this.context.newPage();
    await page.goto(url, { waitUntil: 'load' });
    await this.start(page, picking);
    return page;
  }

  /** With `picking` false it starts as the icon click does: the page works as usual. */
  async start(page: Page, picking = true): Promise<void> {
    const reply = await this.panel.evaluate(
      ([url, on]) => chrome.runtime.sendMessage({ type: 'test/start', url, picking: on }),
      [page.url(), picking] as const,
    );
    expect(reply).toMatchObject({ ok: true });
    await page.bringToFront();
    await expect(page.getByRole('toolbar', { name: 'DOMNote' })).toBeVisible();
  }

  async write(page: Page, remark: string): Promise<void> {
    const box = page.getByRole('dialog', { name: 'New note' });
    await box.getByRole('textbox', { name: 'Your note' }).fill(remark);
    await box.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(box).toBeHidden();
  }

  /**
   * Reads the clipboard from a local page: Chrome grants that permission to web origins only,
   * not to extension pages.
   */
  async clipboard(): Promise<string> {
    const origin = 'http://localhost:4100';
    await this.context.grantPermissions(['clipboard-read'], { origin });
    const reader = await this.context.newPage();
    await reader.goto(`${origin}/cart.html`);
    const text = await reader.evaluate(() => navigator.clipboard.readText());
    await reader.close();
    return text;
  }

  /** Read straight from the extension's database. */
  notes(): Promise<Note[]> {
    return this.panel.evaluate(
      () =>
        new Promise<Note[]>((done, fail) => {
          const open = indexedDB.open('domnote');
          open.onerror = () => fail(open.error);
          open.onsuccess = () => {
            const all = open.result.transaction('notes').objectStore('notes').getAll();
            all.onsuccess = () => {
              open.result.close();
              done((all.result as Note[]).sort((a, b) => a.number - b.number));
            };
          };
        }),
    );
  }

  /** Waits for the picture of a note, or the reason there is none. */
  async picture(number: number): Promise<Note> {
    await expect
      .poll(
        async () => {
          const note = (await this.notes()).find((n) => n.number === number);
          return !!(note?.imageId || note?.imageError);
        },
        { timeout: 15_000 },
      )
      .toBe(true);
    return (await this.notes()).find((n) => n.number === number) as Note;
  }
}

export const newProfile = () => mkdtempSync(join(tmpdir(), 'domnote-'));
export const dropProfile = (dir: string) => rmSync(dir, { recursive: true, force: true });
