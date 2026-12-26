// Loads the real, packaged extension, as https://playwright.dev/docs/chrome-extensions shows.
// The toolbar icon cannot be pressed from a test, so the test build has a message for that.
import { mkdtempSync, rmSync } from 'node:fs';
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

  static async launch(profile: string, build = BUILD): Promise<Loaded> {
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      viewport: { width: 1000, height: 700 },
      args: [`--disable-extensions-except=${build}`, `--load-extension=${build}`],
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const id = new URL(worker.url()).host;
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${id}/sidepanel.html`);
    return new Loaded(context, id, panel);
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
    await box.getByRole('button', { name: 'Save note' }).click();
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
