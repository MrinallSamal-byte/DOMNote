// The only place that touches IndexedDB. The side panel and the background both use it.
// The note number is given inside the transaction that saves the note.

import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import type { BriefPart } from '../core/brief';
import { briefId, newProjectKey, originOf, projectName, routeKey } from '../core/project';
import { applyReply, type ResultEntry } from '../core/result';
import {
  type Brief,
  briefSchema,
  type Note,
  type NoteDraft,
  noteDraftSchema,
  noteSchema,
  type Project,
  projectSchema,
  type Rect,
} from '../core/schema';
import { assertMove } from '../core/status';

export type StoredImage = {
  id: string;
  noteId: string;
  type: string;
  width: number;
  height: number;
  bytes: ArrayBuffer;
  /** Where the noted part is in it. Pictures from before version 0.3 do not say. */
  mark?: Rect | undefined;
  /** Set only while the picture waits for its note. */
  at?: string;
};

interface Db extends DBSchema {
  projects: { key: string; value: unknown };
  notes: {
    key: string;
    value: unknown;
    indexes: {
      projectId: string;
      number: [string, number];
      route: [string, string];
    };
  };
  images: { key: string; value: StoredImage; indexes: { noteId: string } };
  briefs: { key: string; value: unknown; indexes: { projectId: string } };
}

export type NoteList = {
  notes: Note[];
  /** Records that could not be read. The panel says so: a gap is never hidden. */
  broken: number;
};

const now = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

function parseProject(value: unknown): Project | undefined {
  const parsed = projectSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function parseNotes(values: unknown[]): NoteList {
  const notes: Note[] = [];
  let broken = 0;
  for (const value of values) {
    const parsed = noteSchema.safeParse(value);
    if (parsed.success) notes.push(parsed.data);
    else broken++;
  }
  notes.sort((a, b) => a.number - b.number);
  return { notes, broken };
}

/** Nothing of a deleted note is left but its number and what became of it in the briefs. */
const emptied = (note: Note): Note => ({
  ...note,
  remark: '',
  textEdit: undefined,
  tried: undefined,
  places: [],
  errors: [],
  history: note.history.filter((entry) => entry.type === 'sent'),
  imageId: undefined,
  nowImageId: undefined,
  erased: true,
});

export type StoreOptions = {
  name?: string;
  /** Told after every change, with the project that changed. */
  onChange?: (projectId: string) => void;
};

export async function openStore(options: StoreOptions = {}) {
  const db: IDBPDatabase<Db> = await openDB<Db>(options.name ?? 'domnote', 1, {
    // A newer version of DOMNote needs the database to itself for a moment.
    blocking() {
      db.close();
    },
    upgrade(database) {
      database.createObjectStore('projects', { keyPath: 'id' });
      const notes = database.createObjectStore('notes', { keyPath: 'id' });
      notes.createIndex('projectId', 'projectId');
      notes.createIndex('number', ['projectId', 'number'], { unique: true });
      notes.createIndex('route', ['projectId', 'page.routeKey']);
      const images = database.createObjectStore('images', { keyPath: 'id' });
      images.createIndex('noteId', 'noteId');
      const briefs = database.createObjectStore('briefs', { keyPath: 'id' });
      briefs.createIndex('projectId', 'projectId');
    },
  });
  const changed = (projectId: string) => options.onChange?.(projectId);

  async function listProjects(): Promise<Project[]> {
    const all = await db.getAll('projects');
    return all
      .flatMap((value) => parseProject(value) ?? [])
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async function getProject(id: string): Promise<Project | undefined> {
    return parseProject(await db.get('projects', id));
  }

  async function findProjectByOrigin(origin: string): Promise<Project | undefined> {
    return (await listProjects()).find((p) => p.origins.includes(origin));
  }

  async function updateProject(
    id: string,
    change: (project: Project) => Project,
  ): Promise<Project> {
    const tx = db.transaction('projects', 'readwrite');
    const current = parseProject(await tx.store.get(id));
    if (!current) throw new Error('That project is gone.');
    // Numbers only ever go up, whatever the change does.
    const next = change(structuredClone(current));
    const saved = projectSchema.parse({
      ...next,
      id,
      nextNumber: Math.max(next.nextNumber, current.nextNumber),
      nextBrief: Math.max(next.nextBrief, current.nextBrief),
      updatedAt: now(),
    });
    await tx.store.put(saved);
    await tx.done;
    changed(id);
    return saved;
  }

  async function createNote(draft: NoteDraft): Promise<{ note: Note; project: Project }> {
    const content = noteDraftSchema.parse(draft);
    const { origin, title, url } = content.page;
    const tx = db.transaction(['projects', 'notes'], 'readwrite');
    const projects = tx.objectStore('projects');
    const all = (await projects.getAll()).flatMap((v) => parseProject(v) ?? []);
    all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const at = now();
    let project = all.find((p) => p.origins.includes(origin));
    if (!project) {
      let key = newProjectKey();
      while (all.some((p) => p.key === key)) key = newProjectKey();
      project = projectSchema.parse({
        id: newId(),
        key,
        name: projectName(title, url),
        origins: [origin],
        nextNumber: 1,
        nextBrief: 1,
        extraMasks: [],
        createdAt: at,
        updatedAt: at,
      });
    }
    const note = noteSchema.parse({
      ...content,
      id: newId(),
      projectId: project.id,
      number: project.nextNumber,
      status: 'open',
      history: [],
      createdAt: at,
      updatedAt: at,
    });
    const saved = { ...project, nextNumber: project.nextNumber + 1, updatedAt: at };
    await projects.put(saved);
    await tx.objectStore('notes').add(note);
    await tx.done;
    changed(saved.id);
    return { note, project: saved };
  }

  async function getNote(id: string): Promise<Note | undefined> {
    const parsed = noteSchema.safeParse(await db.get('notes', id));
    return parsed.success ? parsed.data : undefined;
  }

  async function listNotes(projectId: string, withDeleted = false): Promise<NoteList> {
    const list = parseNotes(await db.getAllFromIndex('notes', 'projectId', projectId));
    return withDeleted ? list : { ...list, notes: list.notes.filter((n) => !n.deletedAt) };
  }

  async function updateNote(id: string, change: (note: Note) => Note): Promise<Note> {
    const tx = db.transaction('notes', 'readwrite');
    const current = noteSchema.safeParse(await tx.store.get(id));
    if (!current.success) throw new Error('That note is gone.');
    const next = change(structuredClone(current.data));
    const saved = noteSchema.parse({
      ...next,
      id,
      projectId: current.data.projectId,
      number: current.data.number,
      updatedAt: now(),
    });
    await tx.store.put(saved);
    await tx.done;
    changed(saved.projectId);
    return saved;
  }

  async function deleteImages(noteId: string): Promise<void> {
    const tx = db.transaction('images', 'readwrite');
    for (const key of await tx.store.index('noteId').getAllKeys(noteId)) await tx.store.delete(key);
    await tx.done;
  }

  /**
   * The number stays taken, and shows up as a gap. The note can be brought back until it is
   * erased, by hand or after a week.
   */
  async function deleteNote(id: string): Promise<void> {
    await updateNote(id, (note) => ({ ...note, deletedAt: now() }));
  }

  async function restoreNote(id: string): Promise<void> {
    await updateNote(id, ({ deletedAt: _gone, ...note }) => {
      if (note.erased) throw new Error('That note has been erased.');
      return note;
    });
  }

  async function eraseNote(id: string): Promise<void> {
    await deleteImages(id);
    await updateNote(id, emptied);
  }

  /** Notes deleted before then are erased. */
  async function eraseDeleted(before: string): Promise<void> {
    const { notes } = parseNotes(await db.getAll('notes'));
    for (const note of notes) {
      if (note.deletedAt && !note.erased && note.deletedAt < before) await eraseNote(note.id);
    }
  }

  async function putImage(
    noteId: string,
    which: 'before' | 'now',
    image: Omit<StoredImage, 'id' | 'noteId'>,
  ): Promise<Note> {
    const id = newId();
    const note = await getNote(noteId);
    if (!note) throw new Error('That note is gone.');
    const old = which === 'before' ? note.imageId : note.nowImageId;
    await db.put('images', { ...image, id, noteId });
    const saved = await updateNote(noteId, (n) =>
      which === 'before' ? { ...n, imageId: id, imageError: undefined } : { ...n, nowImageId: id },
    );
    if (old) await db.delete('images', old);
    return saved;
  }

  const getImage = (id: string) => db.get('images', id);

  /** A picture taken at the pick, before there is a note for it to belong to. */
  async function putPending(id: string, image: Omit<StoredImage, 'id' | 'noteId' | 'at'>) {
    await db.put('images', { ...image, id, noteId: id, at: now() });
  }

  const dropImage = (id: string) => db.delete('images', id);

  /** Pictures whose note was never saved, such as those of a closed tab. */
  async function dropOldPending(before: string): Promise<void> {
    const tx = db.transaction('images', 'readwrite');
    for await (const cursor of tx.store) {
      if (cursor.value.at && cursor.value.at < before) await cursor.delete();
    }
    await tx.done;
  }

  async function listBriefs(projectId: string): Promise<Brief[]> {
    const all = await db.getAllFromIndex('briefs', 'projectId', projectId);
    return all
      .flatMap((value) => {
        const parsed = briefSchema.safeParse(value);
        return parsed.success ? [parsed.data] : [];
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }

  async function findBrief(id: string): Promise<Brief | undefined> {
    const parsed = briefSchema.safeParse(await db.get('briefs', id));
    return parsed.success ? parsed.data : undefined;
  }

  /**
   * Keeps exactly what was handed over and marks its notes as sent, in one step. Returns
   * false when another brief took the number meanwhile: build the text again.
   */
  async function commitBriefs(
    projectId: string,
    sequence: number,
    parts: BriefPart[],
  ): Promise<boolean> {
    const tx = db.transaction(['projects', 'notes', 'briefs'], 'readwrite');
    const project = parseProject(await tx.objectStore('projects').get(projectId));
    if (!project) throw new Error('That project is gone.');
    if (project.nextBrief !== sequence) {
      await tx.done;
      return false;
    }
    const at = now();
    const notes = tx.objectStore('notes');
    for (const [i, part] of parts.entries()) {
      if (part.id !== briefId(project, sequence + i)) throw new Error('Wrong brief number.');
      for (const noteId of part.noteIds) {
        const note = noteSchema.parse(await notes.get(noteId));
        assertMove(note.status, 'sent');
        await notes.put(
          noteSchema.parse({
            ...note,
            status: 'sent',
            history: [...note.history, { at, type: 'sent', briefId: part.id }],
            updatedAt: at,
          }),
        );
      }
      await tx.objectStore('briefs').add(
        briefSchema.parse({
          id: part.id,
          projectId,
          noteIds: part.noteIds,
          text: part.text,
          followUpTo: part.followUpTo,
          createdAt: at,
        }),
      );
    }
    await tx.objectStore('projects').put({
      ...project,
      nextBrief: sequence + parts.length,
      updatedAt: at,
    });
    await tx.done;
    changed(projectId);
    return true;
  }

  async function recordReply(brief: Brief, entries: ResultEntry[]) {
    const at = now();
    const tx = db.transaction(['notes', 'briefs'], 'readwrite');
    const found: Note[] = [];
    for (const noteId of brief.noteIds) {
      const parsed = noteSchema.safeParse(await tx.objectStore('notes').get(noteId));
      if (parsed.success) found.push(parsed.data);
    }
    const applied = applyReply(found, brief.id, entries, at);
    for (const note of applied.changed) {
      await tx.objectStore('notes').put(noteSchema.parse(note));
    }
    await tx.objectStore('briefs').put({ ...brief, resultAt: at });
    await tx.done;
    changed(brief.projectId);
    return applied;
  }

  async function deleteProject(id: string): Promise<void> {
    const notes = await db.getAllKeysFromIndex('notes', 'projectId', id);
    for (const noteId of notes) await deleteImages(noteId);
    const tx = db.transaction(['projects', 'notes', 'briefs'], 'readwrite');
    for (const noteId of notes) await tx.objectStore('notes').delete(noteId);
    for (const key of await tx.objectStore('briefs').index('projectId').getAllKeys(id)) {
      await tx.objectStore('briefs').delete(key);
    }
    await tx.objectStore('projects').delete(id);
    await tx.done;
    changed(id);
  }

  /** Everything about one project, deleted notes too, so that numbers stay taken. */
  async function exportProject(id: string) {
    const project = await getProject(id);
    if (!project) throw new Error('That project is gone.');
    const { notes, broken } = await listNotes(id, true);
    const images: StoredImage[] = [];
    for (const note of notes) {
      if (note.deletedAt) continue;
      for (const imageId of [note.imageId, note.nowImageId]) {
        const image = imageId ? await db.get('images', imageId) : undefined;
        if (image) images.push(image);
      }
    }
    return {
      project,
      // The file may be meant for someone else, and a deleted note is not.
      notes: notes.map((note) => (note.deletedAt ? emptied(note) : note)),
      briefs: await listBriefs(id),
      images,
      broken,
    };
  }

  /**
   * Adds what is new in a project file and never overwrites what is here. Notes from another
   * person's project, or whose number is taken, get new numbers.
   */
  async function importProject(data: {
    project: Project;
    notes: Note[];
    briefs: Brief[];
    images: StoredImage[];
  }) {
    const tx = db.transaction(['projects', 'notes', 'images', 'briefs'], 'readwrite');
    const projects = (await tx.objectStore('projects').getAll()).flatMap(
      (v) => parseProject(v) ?? [],
    );
    const incoming = data.project;
    const same = projects.find((p) => p.id === incoming.id);
    const shared = projects.find((p) => p.origins.some((o) => incoming.origins.includes(o)));
    const existing = same ?? shared;
    const target: Project = existing
      ? structuredClone(existing)
      : { ...structuredClone(incoming), nextNumber: 1 };
    const own = !existing || !!same;

    const notes = tx.objectStore('notes');
    const taken = new Set(
      (await notes.index('projectId').getAll(target.id)).flatMap((v) => {
        const parsed = noteSchema.safeParse(v);
        return parsed.success ? [parsed.data.number] : [];
      }),
    );
    let next = target.nextNumber;
    for (const n of taken) next = Math.max(next, n + 1);
    if (own) for (const n of data.notes) next = Math.max(next, n.number + 1);
    if (own) next = Math.max(next, incoming.nextNumber);

    let added = 0;
    let skipped = 0;
    let renumbered = 0;
    const addedIds = new Set<string>();
    for (const note of [...data.notes].sort((a, b) => a.number - b.number)) {
      if (await notes.get(note.id)) {
        skipped++;
        continue;
      }
      let number = note.number;
      if (!own || taken.has(number)) {
        number = next++;
        renumbered++;
      }
      taken.add(number);
      next = Math.max(next, number + 1);
      await notes.add(noteSchema.parse({ ...note, projectId: target.id, number }));
      addedIds.add(note.id);
      added++;
    }
    for (const image of data.images) {
      if (addedIds.has(image.noteId) && !(await tx.objectStore('images').get(image.id))) {
        await tx.objectStore('images').add(image);
      }
    }
    // A brief's text names note numbers, so it only comes along when those are unchanged.
    let nextBrief = target.nextBrief;
    if (own && !renumbered) {
      for (const brief of data.briefs) {
        if (await tx.objectStore('briefs').get(brief.id)) continue;
        await tx.objectStore('briefs').add({ ...brief, projectId: target.id });
      }
    }
    if (own) nextBrief = Math.max(nextBrief, incoming.nextBrief);
    const origins = [...new Set([...target.origins, ...incoming.origins])].slice(0, 50);
    await tx
      .objectStore('projects')
      .put(
        projectSchema.parse({ ...target, origins, nextNumber: next, nextBrief, updatedAt: now() }),
      );
    await tx.done;
    changed(target.id);
    return {
      added,
      skipped,
      renumbered,
      projectId: target.id,
      projectName: target.name,
      created: !existing,
    };
  }

  /** Moves one project's notes into another, with new numbers, and removes the empty one. */
  async function mergeProjects(fromId: string, intoId: string): Promise<number> {
    if (fromId === intoId) return 0;
    const tx = db.transaction(['projects', 'notes', 'briefs'], 'readwrite');
    const from = parseProject(await tx.objectStore('projects').get(fromId));
    const into = parseProject(await tx.objectStore('projects').get(intoId));
    if (!from || !into) throw new Error('That project is gone.');
    const moving = parseNotes(await tx.objectStore('notes').index('projectId').getAll(fromId));
    if (moving.broken) throw new Error('Some notes could not be read, so nothing was moved.');
    let next = into.nextNumber;
    for (const note of moving.notes) {
      await tx.objectStore('notes').put({ ...note, projectId: intoId, number: next++ });
    }
    for (const key of await tx.objectStore('briefs').index('projectId').getAllKeys(fromId)) {
      await tx.objectStore('briefs').delete(key);
    }
    await tx.objectStore('projects').put({
      ...into,
      origins: [...new Set([...into.origins, ...from.origins])].slice(0, 50),
      devOrigins: [...new Set([...into.devOrigins, ...from.devOrigins])].slice(0, 50),
      nextNumber: next,
      updatedAt: now(),
    });
    await tx.objectStore('projects').delete(fromId);
    await tx.done;
    changed(intoId);
    return moving.notes.filter((n) => !n.deletedAt).length;
  }

  return {
    db,
    exportProject,
    importProject,
    mergeProjects,
    listProjects,
    getProject,
    findProjectByOrigin,
    updateProject,
    createNote,
    getNote,
    listNotes,
    updateNote,
    deleteNote,
    restoreNote,
    eraseNote,
    eraseDeleted,
    putImage,
    getImage,
    putPending,
    dropImage,
    dropOldPending,
    listBriefs,
    findBrief,
    commitBriefs,
    recordReply,
    deleteProject,
    changed,
    close: () => db.close(),
  };
}

export type Store = Awaited<ReturnType<typeof openStore>>;

export { originOf, routeKey };
