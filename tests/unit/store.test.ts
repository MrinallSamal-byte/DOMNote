import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBriefs } from '../../src/core/brief';
import { readReply } from '../../src/core/result';
import { openStore, type Store } from '../../src/store/db';
import { draft } from './helpers';

let store: Store | undefined;
let counter = 0;
async function fresh() {
  store = await openStore({ name: `test-${Date.now()}-${counter++}` });
  return store;
}
afterEach(() => store?.close());

const bytes = () => new Uint8Array([1, 2, 3]).buffer;

async function brief(s: Store, projectId: string) {
  const project = await s.getProject(projectId);
  if (!project) throw new Error('no project');
  const { notes } = await s.listNotes(projectId);
  const parts = buildBriefs({
    project,
    notes,
    sequence: project.nextBrief,
    mode: 'clipboard',
    screenshots: new Map(),
  });
  expect(await s.commitBriefs(projectId, project.nextBrief, parts)).toBe(true);
  return parts;
}

describe('numbers', () => {
  it('gives 100 notes saved at once 100 different numbers in one project', async () => {
    const s = await fresh();
    const saved = await Promise.all(Array.from({ length: 100 }, () => s.createNote(draft())));
    const numbers = saved.map((r) => r.note.number).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(await s.listProjects()).toHaveLength(1);
    expect((await s.listProjects())[0]?.nextNumber).toBe(101);
  });

  it('never reuses the number of a deleted note', async () => {
    const s = await fresh();
    const first = await s.createNote(draft());
    const second = await s.createNote(draft());
    await s.deleteNote(second.note.id);
    const third = await s.createNote(draft());
    expect([first.note.number, third.note.number]).toEqual([1, 3]);
    expect((await s.listNotes(first.project.id)).notes.map((n) => n.number)).toEqual([1, 3]);
    expect((await s.listNotes(first.project.id, true)).notes).toHaveLength(3);
  });

  it('keeps numbers per project and makes one project per new address', async () => {
    const s = await fresh();
    await s.createNote(draft());
    const other = await s.createNote(
      draft({
        page: {
          url: 'https://other.example/',
          origin: 'https://other.example',
          routeKey: '/',
          title: 'Other',
        },
      }),
    );
    expect(other.note.number).toBe(1);
    expect(other.project.name).toBe('Other');
    expect(await s.listProjects()).toHaveLength(2);
  });

  it('refuses a draft that says nothing', async () => {
    const s = await fresh();
    await expect(s.createNote(draft({ remark: '   ' }))).rejects.toThrow();
  });

  it('reports a record it cannot read, and does not hide the gap', async () => {
    const s = await fresh();
    const { project } = await s.createNote(draft());
    await s.db.put('notes', {
      id: 'bad',
      projectId: project.id,
      number: 99,
      page: { routeKey: '/' },
    });
    const list = await s.listNotes(project.id);
    expect(list.notes).toHaveLength(1);
    expect(list.broken).toBe(1);
  });
});

describe('briefs and replies', () => {
  it('marks notes as sent and keeps the exact text', async () => {
    const s = await fresh();
    const { project } = await s.createNote(draft());
    const [part] = await brief(s, project.id);
    const kept = await s.listBriefs(project.id);
    expect(kept.map((b) => b.text)).toEqual([part?.text]);
    expect((await s.listNotes(project.id)).notes[0]?.status).toBe('sent');
    expect((await s.getProject(project.id))?.nextBrief).toBe(2);
  });

  it('does not reuse a brief number that was taken meanwhile', async () => {
    const s = await fresh();
    const { project } = await s.createNote(draft());
    const parts = await brief(s, project.id);
    expect(await s.commitBriefs(project.id, 1, parts)).toBe(false);
    expect(await s.listBriefs(project.id)).toHaveLength(1);
  });

  it('shows the note that the reply left out as missed', async () => {
    const s = await fresh();
    const { project } = await s.createNote(draft());
    await s.createNote(draft({ remark: 'Second' }));
    const [part] = await brief(s, project.id);
    const reply = readReply(
      `\`\`\`domnote-result\n{"brief":"${part?.id}","results":[{"id":"N1","status":"done","files":["a.ts"],"summary":"ok"}]}\n\`\`\``,
    );
    if (!reply.ok) throw new Error(reply.reason);
    const kept = await s.findBrief(part?.id ?? '');
    if (!kept) throw new Error('no brief');
    await s.recordReply(kept, reply.reply.entries);
    expect((await s.listNotes(project.id)).notes.map((n) => n.status)).toEqual(['done', 'missed']);
  });
});

describe('export, delete, import', () => {
  async function filled(s: Store) {
    const { project, note } = await s.createNote(draft());
    await s.createNote(draft({ remark: 'Second' }));
    await s.putImage(note.id, 'before', {
      type: 'image/webp',
      width: 10,
      height: 10,
      bytes: bytes(),
    });
    await brief(s, project.id);
    const third = await s.createNote(draft({ remark: 'Third' }));
    await s.deleteNote(third.note.id);
    return project.id;
  }

  it('gives equal data back, with pictures, and adds nothing the second time', async () => {
    const s = await fresh();
    const id = await filled(s);
    const before = await s.exportProject(id);
    await s.deleteProject(id);
    expect(await s.listProjects()).toEqual([]);

    const first = await s.importProject(before);
    expect(first).toMatchObject({ added: 3, renumbered: 0, skipped: 0, created: true });
    const after = await s.exportProject(id);
    expect(after.notes).toEqual(before.notes);
    expect(after.briefs).toEqual(before.briefs);
    expect(after.images).toEqual(before.images);
    expect(after.project.nextNumber).toBe(4);
    expect(after.project.nextBrief).toBe(2);

    const again = await s.importProject(before);
    expect(again).toMatchObject({ added: 0, skipped: 3 });
    expect((await s.exportProject(id)).notes).toHaveLength(3);
  });

  it("gives another person's notes new numbers and says so", async () => {
    const mine = await fresh();
    const theirs = await openStore({ name: `other-${Date.now()}` });
    const { project } = await mine.createNote(draft({ remark: 'Mine' }));
    await theirs.createNote(draft({ remark: 'Theirs one' }));
    const second = await theirs.createNote(draft({ remark: 'Theirs two' }));
    const file = await theirs.exportProject(second.project.id);
    theirs.close();

    const result = await mine.importProject(file);
    expect(result).toMatchObject({
      added: 2,
      renumbered: 2,
      created: false,
      projectId: project.id,
    });
    const { notes } = await mine.listNotes(project.id);
    expect(notes.map((n) => [n.number, n.remark])).toEqual([
      [1, 'Mine'],
      [2, 'Theirs one'],
      [3, 'Theirs two'],
    ]);
    expect(await mine.importProject(file)).toMatchObject({ added: 0, skipped: 2 });
  });

  it('moves notes between projects with new numbers', async () => {
    const s = await fresh();
    const a = await s.createNote(draft());
    const b = await s.createNote(
      draft({
        page: {
          url: 'https://shop.example/',
          origin: 'https://shop.example',
          routeKey: '/',
          title: 'Live',
        },
      }),
    );
    expect(await s.mergeProjects(b.project.id, a.project.id)).toBe(1);
    const projects = await s.listProjects();
    expect(projects).toHaveLength(1);
    expect(projects[0]?.origins).toEqual(['http://localhost:3000', 'https://shop.example']);
    expect((await s.listNotes(a.project.id)).notes.map((n) => n.number)).toEqual([1, 2]);
  });
});

describe('deleted notes', () => {
  async function deletedOne(s: Store) {
    const { note, project } = await s.createNote(draft({ remark: 'Secret plan.' }));
    await s.putImage(note.id, 'before', {
      type: 'image/webp',
      width: 1,
      height: 1,
      bytes: bytes(),
    });
    await s.deleteNote(note.id);
    return { id: note.id, projectId: project.id };
  }

  it('come back whole, with the picture', async () => {
    const s = await fresh();
    const { id, projectId } = await deletedOne(s);
    expect((await s.listNotes(projectId)).notes).toEqual([]);
    await s.restoreNote(id);
    const [note] = (await s.listNotes(projectId)).notes;
    expect(note?.remark).toBe('Secret plan.');
    expect(await s.getImage(note?.imageId ?? '')).toBeTruthy();
  });

  it('are erased after a while: only the number is left', async () => {
    const s = await fresh();
    const { id, projectId } = await deletedOne(s);
    const kept = await s.createNote(draft());
    await s.eraseDeleted('2020-01-01T00:00:00.000Z');
    expect((await s.getNote(id))?.remark).toBe('Secret plan.');
    await s.eraseDeleted('2999-01-01T00:00:00.000Z');
    expect(JSON.stringify(await s.db.getAll('notes'))).not.toContain('Secret plan.');
    expect(await s.db.getAll('images')).toEqual([]);
    expect((await s.listNotes(projectId, true)).notes.map((n) => n.number)).toEqual([1, 2]);
    expect((await s.getNote(kept.note.id))?.remark).toBe(draft().remark);
    await expect(s.restoreNote(id)).rejects.toThrow('erased');
  });

  it('leave their number and nothing else in a project file', async () => {
    const s = await fresh();
    const { projectId } = await deletedOne(s);
    const file = await s.exportProject(projectId);
    expect(file.notes.map((n) => n.number)).toEqual([1]);
    expect(file.images).toEqual([]);
    expect(JSON.stringify(file)).not.toContain('Secret plan.');
  });
});
