// A stand-in for Chrome around the real overlay: the background handlers and the store run in
// Node, the built overlay and page script run in the fixture page.

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type BrowserContext, expect, type Page } from '@playwright/test';
import { build } from 'vite';
import { createHandlers, type Platform, type TabState } from '../../src/background/handlers';
import { contentMessageSchema, type OverlayMessage } from '../../src/core/messages';
import type { Note, Project } from '../../src/core/schema';
import { openStore, type Store } from '../../src/store/db';

const OUT = resolve(process.env.DOMNOTE_BUILD ?? '.output-test/chrome-mv3');
export const HTML = 'http://localhost:4100';
export const HOSTILE = 'http://localhost:4101';
export const VITE = 'http://localhost:5173';
export const NEXT = 'http://localhost:3000';
export const REACT18 = 'http://localhost:5174';

let libCode: Promise<string> | undefined;
/** Bundles tests/page/lib.ts into one script that sets `window.DN`. */
export function lib(): Promise<string> {
  libCode ??= build({
    configFile: false,
    logLevel: 'error',
    define: { __DOMNOTE_TEST__: 'true' },
    build: {
      write: false,
      minify: false,
      lib: { entry: resolve('tests/page/lib.ts'), formats: ['iife'], name: 'DN' },
    },
  }).then((result) => {
    const first = Array.isArray(result) ? result[0] : result;
    if (!first || !('output' in first)) throw new Error('no bundle');
    return first.output[0].code;
  });
  return libCode;
}

const STUB = `
  window.__domnoteListeners = [];
  window.chrome = window.chrome || {};
  window.chrome.runtime = {
    id: 'test-ext',
    getURL: (path) => 'chrome-extension://test-ext/' + path,
    sendMessage: (message) => window.__domnoteSend(message),
    onMessage: { addListener: (fn) => window.__domnoteListeners.push(fn) },
  };
`;

const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

let counter = 0;

export class Fake {
  readonly local = new Map<string, unknown>();
  readonly tabs = new Map<number, TabState>();
  /** What the page asked the side panel to open. */
  readonly opened: (string | undefined)[] = [];
  private composer: Page | undefined;
  /** Messages still being handled, so that a test does not close the page under one. */
  private readonly busy = new Set<Promise<unknown>>();
  /** Set to make the next capture fail. */
  captureError: string | undefined;
  /** Makes a capture late, as Chrome's limit of two a second can. */
  captureDelay = 0;
  /** Where the outline of the last picture was drawn, in the picture's own pixels. */
  outline: { x: number; y: number; width: number; height: number } | undefined;

  private constructor(
    readonly context: BrowserContext,
    readonly page: Page,
    readonly store: Store,
  ) {}

  static async create(context: BrowserContext, page: Page): Promise<Fake> {
    const store = await openStore({ name: `page-test-${process.pid}-${Date.now()}-${counter++}` });
    const fake = new Fake(context, page, store);
    // The guide for new users has tests of its own.
    fake.local.set('settings', { guide: 'done' });
    const handlers = createHandlers(store, fake.platform());
    await page.addInitScript(STUB);
    await page.exposeBinding('__domnoteSend', async (source, raw: unknown) => {
      const message = contentMessageSchema.safeParse(raw);
      if (!message.success) return { ok: false, error: message.error.message };
      const work = handlers
        .content(message.data, { tabId: 1, url: source.frame.url() })
        .catch((error: unknown) => ({ ok: false, error: String(error) }));
      fake.busy.add(work);
      try {
        return await work;
      } finally {
        fake.busy.delete(work);
      }
    });
    return fake;
  }

  private platform(): Platform {
    return {
      capture: async () => {
        if (this.captureError) throw new Error(this.captureError);
        if (this.captureDelay) await new Promise((done) => setTimeout(done, this.captureDelay));
        const png = await this.page.screenshot({ type: 'png' });
        return new Blob([new Uint8Array(png)], { type: 'image/png' });
      },
      // The plan is pure; the drawing needs a canvas, so it happens in a blank page.
      compose: async (picture, planFor) => {
        const png = Buffer.from(await picture.arrayBuffer());
        const plan = planFor(pngSize(png));
        if (!plan) throw new Error('The element was not on screen.');
        this.outline = plan.outline;
        if (!this.composer || this.composer.isClosed()) {
          // Its own window: a hidden tab is slowed down so much that pictures queue up.
          const browser = this.context.browser();
          if (!browser) throw new Error('no browser');
          this.composer = await (await browser.newContext()).newPage();
          await this.composer.addScriptTag({ content: await lib() });
        }
        const made = await this.composer.evaluate(
          async ([data, shot]) => {
            const input = await (await fetch(`data:image/png;base64,${data}`)).blob();
            // biome-ignore lint/suspicious/noExplicitAny: the bundle's global
            const out = await (window as any).DN.composeShot(input, () => shot);
            return { ...out, bytes: Array.from(new Uint8Array(out.bytes)) };
          },
          [png.toString('base64'), plan] as const,
        );
        return { ...made, bytes: new Uint8Array(made.bytes).buffer };
      },
      send: (_tabId, message) => this.send(message),
      local: {
        get: async (key) => this.local.get(key),
        set: async (key, value) => void this.local.set(key, value),
        remove: async (key) => void this.local.delete(key),
      },
      setTab: async (id, state) => void (state ? this.tabs.set(id, state) : this.tabs.delete(id)),
      getTab: async (id) => this.tabs.get(id),
      openPanel: async (_id, noteId) => void this.opened.push(noteId),
      wait: (ms) => new Promise((done) => setTimeout(done, ms)),
      now: () => Date.now(),
    };
  }

  /** A message from the background to the page. */
  send(message: OverlayMessage): Promise<unknown> {
    return this.page.evaluate(
      (m) =>
        new Promise((done) => {
          // biome-ignore lint/suspicious/noExplicitAny: set up by the stub
          const listen = (window as any).__domnoteListeners[0];
          if (!listen?.(m, { id: 'test-ext' }, done)) done(undefined);
        }),
      message,
    );
  }

  /** Injects the page script and the overlay, as the icon click does. */
  async inject(): Promise<void> {
    // Evaluated, not added as script tags: tags in a frame hand back handles that Playwright
    // sometimes loses track of.
    const probe = readFileSync(`${OUT}/page-probe.js`, 'utf8');
    for (const frame of this.page.frames()) await frame.evaluate(`${probe};undefined`);
    await this.page.evaluate(`${readFileSync(`${OUT}/overlay.js`, 'utf8')};undefined`);
  }

  async open(url: string, picking = true): Promise<void> {
    await this.page.goto(url, { waitUntil: 'load' });
    await this.start(picking);
  }

  async start(picking = true): Promise<void> {
    await this.inject();
    await this.send({ type: 'overlay/start', picking });
    await expect(this.page.getByRole('toolbar', { name: 'DOMNote' })).toBeVisible();
  }

  async projects(): Promise<Project[]> {
    return this.store.listProjects();
  }

  async notes(): Promise<Note[]> {
    const [project] = await this.store.listProjects();
    return project ? (await this.store.listNotes(project.id)).notes : [];
  }

  async note(number: number): Promise<Note> {
    await expect.poll(async () => (await this.notes()).some((n) => n.number === number)).toBe(true);
    return (await this.notes()).find((n) => n.number === number) as Note;
  }

  get box() {
    return this.page.getByRole('dialog', { name: 'New note' });
  }

  /** Something from the small menu of the note box. */
  async choose(name: string | RegExp): Promise<void> {
    await this.box.getByRole('button', { name: 'More' }).click();
    const menu = this.page.getByRole('menu', { name: 'More' });
    await menu.locator('button').filter({ hasText: name }).click();
    await expect(menu).toBeHidden();
  }

  /** The box around the picked one, or one inside it, by its name. */
  async around(name: string): Promise<void> {
    await this.which.click();
    await this.page.getByRole('menuitemcheckbox', { name, exact: true }).click();
  }

  get which() {
    return this.box.getByRole('button', { name: /Pick a box around it or inside it/ });
  }

  /** Something from the small menu of the toolbar. */
  async bar(name: string): Promise<void> {
    const bar = this.page.getByRole('toolbar', { name: 'DOMNote' });
    await bar.getByRole('button', { name: 'More' }).click();
    await bar.getByRole('menuitem', { name }).click();
  }

  /** Types into the open note box and saves. */
  async write(remark: string): Promise<void> {
    await this.box.getByRole('textbox', { name: 'Your note' }).fill(remark);
    await this.box.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(this.box).toBeHidden();
  }

  /** Waits until the picture of a note is there, or says why it is not. */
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
    return this.note(number);
  }

  async close(): Promise<void> {
    await Promise.race([
      Promise.allSettled([...this.busy]),
      new Promise((done) => setTimeout(done, 10_000)),
    ]);
    await this.composer?.context().close();
    this.store.close();
  }
}
