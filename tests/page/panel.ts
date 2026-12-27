// Opens the built side panel as a web page, with a stand-in for the Chrome calls it makes.
// Notes are put in through the panel's own "Import a project file".

import 'fake-indexeddb/auto';
import type { Page } from '@playwright/test';
import type { Note, NoteDraft } from '../../src/core/schema';
import { backupFile } from '../../src/panel/files';
import { openStore } from '../../src/store/db';

export const PANEL = 'http://localhost:4200/sidepanel.html';

const STUB = `
  window.__sent = [];
  window.__session = {};
  window.__local = {};
  const listeners = { addListener() {}, removeListener() {} };
  const changes = [];
  window.__setSession = (values) => {
    Object.assign(window.__session, values);
    for (const listen of changes) listen({}, 'session');
  };
  window.chrome = {
    runtime: {
      id: 'test-ext',
      getURL: (path) => 'http://localhost:4200/' + path,
      getManifest: () => ({ version: '0.0.0' }),
      sendMessage: async (message) => { window.__sent.push(message); return { ok: true }; },
      onMessage: listeners,
    },
    tabs: {
      query: async () => [{ id: 1, url: 'http://localhost:3000/', windowId: 1 }],
      create: async () => ({ id: 2 }),
      onActivated: listeners,
    },
    storage: {
      session: { get: async () => ({ ...window.__session }) },
      local: {
        get: async () => ({ ...window.__local }),
        set: async (values) => void Object.assign(window.__local, values),
      },
      onChanged: { addListener: (listen) => changes.push(listen), removeListener() {} },
    },
    permissions: {
      request: async (what) => { window.__sent.push({ asked: what.origins }); return true; },
      contains: async () => window.__allowed !== false,
    },
  };
`;

let counter = 0;

/** A project file holding the given notes, made with the real store. */
export async function projectFile(
  drafts: NoteDraft[],
  options: { picture?: ArrayBuffer; change?: (note: Note) => Note } = {},
): Promise<Buffer> {
  const store = await openStore({ name: `panel-${process.pid}-${Date.now()}-${counter++}` });
  let projectId = '';
  for (const draft of drafts) {
    const { note, project } = await store.createNote(draft);
    projectId = project.id;
    if (options.picture) {
      await store.putImage(note.id, 'before', {
        type: 'image/webp',
        width: 40,
        height: 20,
        bytes: options.picture,
      });
    }
    if (options.change) await store.updateNote(note.id, options.change);
  }
  const file = await backupFile(store, projectId);
  store.close();
  return Buffer.from(file);
}

export async function openPanel(page: Page, file?: Buffer | string): Promise<void> {
  await page.addInitScript(STUB);
  await page.goto(PANEL);
  if (!file) return;
  await page
    .getByLabel('Import a project file')
    .setInputFiles(
      typeof file === 'string'
        ? file
        : { name: 'notes.zip', mimeType: 'application/zip', buffer: file },
    );
  await page.getByRole('button', { name: /^Copy \d+ note/ }).waitFor();
}

/** Something from one of the small menus. */
export async function pressMenu(page: Page, menu: string, item: string): Promise<void> {
  await page.getByRole('button', { name: menu, exact: true }).click();
  await page.getByRole('menu').locator('button').filter({ hasText: item }).click();
}
