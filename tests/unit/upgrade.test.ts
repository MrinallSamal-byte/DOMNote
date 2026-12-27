// Notes made with an earlier version stay as they were. The files in made-by-… were written
// by that version's own code.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { readSettings } from '../../src/core/settings';
import { importFile } from '../../src/panel/files';
import { openStore, type Store } from '../../src/store/db';

const at = (version: string, name: string) =>
  new URL(`./made-by-${version}/${name}`, import.meta.url);

type Records = Record<'projects' | 'notes' | 'images' | 'briefs', Record<string, unknown>[]>;

/** The database as that version left it. */
async function oldDatabase(name: string, version: string): Promise<void> {
  const records = JSON.parse(readFileSync(at(version, 'records.json'), 'utf8')) as Records;
  const db = await openDB(name, 1, {
    upgrade(database) {
      database.createObjectStore('projects', { keyPath: 'id' });
      const notes = database.createObjectStore('notes', { keyPath: 'id' });
      notes.createIndex('projectId', 'projectId');
      notes.createIndex('number', ['projectId', 'number'], { unique: true });
      notes.createIndex('route', ['projectId', 'page.routeKey']);
      database.createObjectStore('images', { keyPath: 'id' }).createIndex('noteId', 'noteId');
      database.createObjectStore('briefs', { keyPath: 'id' }).createIndex('projectId', 'projectId');
    },
  });
  for (const [store, all] of Object.entries(records)) {
    for (const record of all) {
      const { bytes } = record as { bytes?: { bytes: number[] } };
      await db.put(
        store,
        bytes ? { ...record, bytes: Uint8Array.from(bytes.bytes).buffer } : record,
      );
    }
  }
  db.close();
}

async function expectTheOldNotes(store: Store) {
  const [project] = await store.listProjects();
  expect(project).toMatchObject({ name: 'Shop', nextNumber: 6, nextBrief: 2 });
  const id = project?.id ?? '';
  const { notes, broken } = await store.listNotes(id);
  expect(broken).toBe(0);
  expect(notes.map((n) => [n.number, n.kind, n.status, n.remark])).toEqual([
    [1, 'change', 'done', 'Bigger on phones.'],
    [2, 'fix', 'missed', 'The total is wrong.'],
    [4, 'change', 'open', ''],
    [5, 'ask', 'open', 'Why is this page slow?'],
  ]);
  expect(notes[1]?.errors).toEqual(['Total failed']);
  expect(notes[2]?.textEdit).toEqual({ from: 'Buy Pro', to: 'Order Pro' });
  expect(notes[2]?.tried).toEqual([{ property: 'font-size', from: '16px', to: '24px' }]);
  const picture = await store.getImage(notes[0]?.imageId ?? '');
  expect([...new Uint8Array(picture?.bytes ?? new ArrayBuffer(0))]).toEqual([82, 73, 70, 70]);
  expect((await store.listBriefs(id)).map((b) => b.noteIds.length)).toEqual([2]);
  return id;
}

describe.each(['0.2.0', '0.3.0'])('coming from version %s', (version) => {
  it('opens the same notes, pictures and briefs, and goes on counting', async () => {
    await oldDatabase(`upgrade-${version}`, version);
    const store = await openStore({ name: `upgrade-${version}` });
    const id = await expectTheOldNotes(store);
    // The deleted one keeps its number, and can still be brought back.
    const all = (await store.listNotes(id, true)).notes;
    expect(all.map((n) => n.number)).toEqual([1, 2, 3, 4, 5]);
    await store.restoreNote(all[2]?.id ?? '');
    expect((await store.listNotes(id)).notes[2]?.remark).toBe('Not needed after all.');
    store.close();
  });

  it('imports a project file made then', async () => {
    const store = await openStore({ name: `upgrade-import-${version}` });
    const done = await importFile(store, new Uint8Array(readFileSync(at(version, 'backup.zip'))));
    expect(done).toMatchObject({ added: 5, skipped: 0, renumbered: 0 });
    await expectTheOldNotes(store);
    store.close();
  });

  it('keeps the settings chosen then', () => {
    expect(readSettings({ hold: 'ctrl+shift', keepPicking: true })).toMatchObject({
      hold: 'ctrl+shift',
      keepPicking: true,
      dock: 'bottom middle',
    });
  });
});
