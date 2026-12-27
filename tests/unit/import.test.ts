// Project files that are damaged, cut short or made up: they are refused in plain words, and
// what is already there stays exactly as it is.
import 'fake-indexeddb/auto';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { crc32 } from '../../src/core/zip';
import { backupFile, importFile } from '../../src/panel/files';
import { openStore, type Store } from '../../src/store/db';
import { draft, place, seeded } from './helpers';

let count = 0;
const fresh = () => openStore({ name: `import-${count++}` });

async function withNotes(store: Store, words: string, size = 4): Promise<string> {
  let id = '';
  for (let i = 0; i < size; i++) {
    const { note, project } = await store.createNote(
      draft({ remark: `${words} ${i}`, places: [place({ selector: `b:nth-of-type(${i + 1})` })] }),
    );
    id = project.id;
    await store.putImage(note.id, 'before', {
      type: 'image/webp',
      width: 10,
      height: 10,
      bytes: new Uint8Array(64).fill(i + 1).buffer,
    });
  }
  return id;
}

const everything = async (store: Store) => {
  const projects = await store.listProjects();
  const notes = await Promise.all(projects.map((p) => store.listNotes(p.id, true)));
  return JSON.stringify([projects, notes]);
};

/** Refused with a sentence for people, or taken in whole: nothing in between. */
async function tryIt(store: Store, bytes: Uint8Array): Promise<string> {
  try {
    await importFile(store, bytes);
    return '';
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return (error as Error).message;
  }
}

describe('damaged project files', () => {
  it('cut short or changed at random, they never harm what is there', async () => {
    const other = await fresh();
    const good = await backupFile(other, await withNotes(other, 'From the file'));
    const random = seeded(7);
    const reasons = new Set<string>();
    for (let round = 0; round < 150; round++) {
      const store = await fresh();
      const mine = await withNotes(store, 'Mine', 2);
      const before = await everything(store);
      const bad = good.slice(0, round % 3 ? good.length : Math.floor(random() * good.length));
      for (let i = 0; i < 1 + (round % 6); i++) {
        bad[Math.floor(random() * bad.length)] = Math.floor(random() * 256);
      }
      const reason = await tryIt(store, bad);
      if (reason) {
        reasons.add(reason);
        expect(await everything(store)).toBe(before);
      } else {
        const { notes, broken } = await store.listNotes(mine);
        expect(broken).toBe(0);
        // Mine are still there under their own numbers.
        expect(notes.slice(0, 2).map((n) => [n.number, n.remark])).toEqual([
          [1, 'Mine 0'],
          [2, 'Mine 1'],
        ]);
        expect(new Set(notes.map((n) => n.number)).size).toBe(notes.length);
        // And what came in says what it said when it was saved, not something garbled.
        const projects = await store.listProjects();
        const all = await Promise.all(projects.map((p) => store.listNotes(p.id)));
        const words = all.flatMap((p) => p.notes.map((n) => n.remark));
        expect(words.filter((w) => !/^Mine [01]$/.test(w)).sort()).toEqual(
          [0, 1, 2, 3].map((i) => `From the file ${i}`),
        );
      }
      store.close();
    }
    for (const reason of reasons) expect(reason).toMatch(/^That (file|is) /);
    expect(reasons.size).toBeGreaterThan(0);
    other.close();
  });

  it('well-formed files with made-up contents are refused', async () => {
    const other = await fresh();
    const files = unzipSync(await backupFile(other, await withNotes(other, 'From the file')));
    const text = new TextDecoder().decode(files['project.json']);
    const change = (edit: (data: Record<string, never>) => void) => {
      const data = JSON.parse(text);
      edit(data);
      return zipSync({ ...files, 'project.json': strToU8(JSON.stringify(data)) });
    };
    const cases: Uint8Array[] = [
      new Uint8Array(0),
      strToU8('not a zip at all'),
      zipSync({ 'readme.txt': strToU8('hello') }),
      zipSync({ 'project.json': strToU8('null') }),
      zipSync({ 'project.json': strToU8('{"format":"domnote","version":1,"kind":"backup"}') }),
      change((d) => Object.assign(d, { version: 99 })),
      change((d) => Object.assign(d, { notes: 'none' })),
      change((d) => Object.assign((d.notes as unknown as object[])[0] ?? {}, { number: -4 })),
      change((d) =>
        Object.assign((d.notes as unknown as object[])[0] ?? {}, { remark: 'x'.repeat(5000) }),
      ),
    ];
    for (const [i, bytes] of cases.entries()) {
      const store = await fresh();
      await withNotes(store, 'Mine', 1);
      const before = await everything(store);
      const reason = await tryIt(store, bytes);
      expect([i, reason]).toEqual([i, expect.stringMatching(/^That /)]);
      expect(await everything(store)).toBe(before);
      store.close();
    }
    other.close();
  });

  it('two notes with one number both come in, the second under a new one', async () => {
    const other = await fresh();
    const files = unzipSync(await backupFile(other, await withNotes(other, 'From the file')));
    const data = JSON.parse(new TextDecoder().decode(files['project.json']));
    data.notes[1].number = data.notes[0].number;
    const store = await fresh();
    const text = strToU8(JSON.stringify(data));
    expect(await importFile(store, zipSync({ ...files, 'project.json': text }))).toMatchObject({
      added: 4,
      renumbered: 1,
    });
    const { notes } = await store.listNotes(data.project.id);
    expect(new Set(notes.map((n) => n.number)).size).toBe(4);
    expect(new Set(notes.map((n) => n.remark)).size).toBe(4);
    store.close();
    other.close();
  });

  it('a file with one garbled letter is refused, though it would still read', async () => {
    // Kept as it is in the file, not packed, so that a letter can be changed in place.
    const other = await fresh();
    const files = unzipSync(await backupFile(other, await withNotes(other, 'From the file')));
    const bytes = zipSync(files, { level: 0 });
    const where = new TextDecoder('latin1').decode(bytes).indexOf('From the file 2');
    expect(where).toBeGreaterThan(0);
    const store = await fresh();
    expect(await tryIt(store, bytes)).toBe('');
    bytes[where] = 'P'.charCodeAt(0);
    const second = await fresh();
    expect(await tryIt(second, bytes)).toBe('That file is damaged and could not be opened.');
    expect(await second.listProjects()).toEqual([]);
    for (const s of [store, second, other]) s.close();
  });

  it('a garbled picture stays out, and is counted', async () => {
    const other = await fresh();
    const files = unzipSync(await backupFile(other, await withNotes(other, 'From the file')));
    const bytes = zipSync(files, { level: 0 });
    // The second picture is 64 times the number 2.
    const where = bytes.findIndex((_, i) => bytes.subarray(i, i + 64).every((b) => b === 2));
    expect(where).toBeGreaterThan(0);
    bytes[where + 5] = 9;
    const store = await fresh();
    expect(await importFile(store, bytes)).toMatchObject({ added: 4, noPicture: 1 });
    store.close();
    other.close();
  });

  it('the check sum is the one zip files use', () => {
    // The published check value of CRC-32.
    expect(crc32(strToU8('123456789'))).toBe(0xcbf43926);
  });

  it('says so when a picture is missing from the file', async () => {
    const other = await fresh();
    const files = unzipSync(await backupFile(other, await withNotes(other, 'From the file')));
    const picture = Object.keys(files).find((name) => name.startsWith('images/')) ?? '';
    delete files[picture];
    const store = await fresh();
    expect(await importFile(store, zipSync(files))).toMatchObject({ added: 4, noPicture: 1 });
    store.close();
    other.close();
  });
});
