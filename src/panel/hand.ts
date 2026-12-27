// Handing the notes over: the text is built, leaves, and only then are the notes marked as sent.

import { type BriefPart, buildBriefs, screenshotName, withPictures } from '../core/brief';
import type { Brief, Note, Project } from '../core/schema';
import { canMove } from '../core/status';
import { briefPackage, download, slug } from './files';
import { data, getStore, message, reload, say, show } from './state';

type Mode = 'clipboard' | 'package';

export function buildParts(
  project: Project,
  notes: Note[],
  mode: Mode,
  leftOut: ReadonlySet<string> = new Set(),
): BriefPart[] {
  const screenshots = new Map(
    notes.filter((n) => n.imageId && !leftOut.has(n.id)).map((n) => [n.id, screenshotName(n)]),
  );
  return buildBriefs({ project, notes, sequence: project.nextBrief, mode, screenshots });
}

async function commit(project: Project, parts: BriefPart[]): Promise<void> {
  const done = await getStore().commitBriefs(project.id, project.nextBrief, parts);
  // Before anything shows it, or the results of the last one would flash up.
  await reload();
  if (done) return;
  throw new Error('Another brief was made meanwhile. Press it again.');
}

/** Says what went wrong instead of throwing. */
export async function attempt(work: () => Promise<void>): Promise<void> {
  message.value = '';
  try {
    await work();
  } catch (error) {
    message.value = error instanceof Error ? error.message : 'That did not work.';
  }
}

export const count = (n: number): string => `${n} ${n === 1 ? 'note' : 'notes'}`;

/** One press: on the clipboard, marked as sent, and on to where the reply goes. */
export const copyNotes = (notes: Note[]) =>
  attempt(async () => {
    const { project } = data.value;
    if (!project || !notes.length) return;
    const parts = buildParts(project, notes, 'clipboard');
    const first = parts[0];
    if (!first) return;
    await navigator.clipboard.writeText(first.text);
    await commit(project, parts);
    show({ name: 'results', briefId: first.id });
    say(
      parts.length > 1
        ? `Copied part 1 of ${parts.length}`
        : `Copied ${count(notes.length)}. Paste ${notes.length === 1 ? 'it' : 'them'} into your AI`,
    );
  });

async function zipsOf(
  project: Project,
  parts: Pick<Brief, 'id' | 'noteIds' | 'followUpTo' | 'text'>[],
  notes: Note[],
  leftOut: ReadonlySet<string>,
) {
  const images = new Map<string, ArrayBuffer>();
  for (const note of notes) {
    if (!note.imageId || leftOut.has(note.id)) continue;
    const image = await getStore().getImage(note.imageId);
    if (image) images.set(note.id, image.bytes);
  }
  return parts.map((part) => ({
    name: `domnote-${slug(project.name)}-${part.id}.zip`,
    bytes: briefPackage(
      part,
      notes.filter((n) => part.noteIds.includes(n.id)),
      images,
    ),
  }));
}

export const saveNotes = (notes: Note[], leftOut: ReadonlySet<string>) =>
  attempt(async () => {
    const { project } = data.value;
    if (!project || !notes.length) return;
    const parts = buildParts(project, notes, 'package', leftOut);
    const zips = await zipsOf(project, parts, notes, leftOut);
    await commit(project, parts);
    for (const zip of zips) download(zip.bytes, zip.name, 'application/zip');
    show({ name: 'results', briefId: parts[0]?.id ?? '' });
    say('Saved to your downloads');
  });

/** The text of a brief that has gone out, naming its pictures. */
export const picturedText = (brief: Brief, notes: Note[], leftOut: ReadonlySet<string>) =>
  withPictures(
    brief.text,
    new Map(
      notes
        .filter((n) => n.imageId && !leftOut.has(n.id))
        .map((n) => [n.number, screenshotName(n)]),
    ),
  );

/** The pictures for a brief that has already gone out, under the same name. */
export const saveAgain = (brief: Brief, notes: Note[], leftOut: ReadonlySet<string>) =>
  attempt(async () => {
    const { project } = data.value;
    if (!project) return;
    const part = { ...brief, text: picturedText(brief, notes, leftOut) };
    for (const zip of await zipsOf(project, [part], notes, leftOut)) {
      download(zip.bytes, zip.name, 'application/zip');
    }
    show({ name: 'results', briefId: brief.id });
    say('Saved to your downloads');
  });

/** A copied brief once more, word for word. */
export const copyAgain = (brief: Brief, words = 'Copied again') =>
  attempt(async () => {
    await navigator.clipboard.writeText(brief.text);
    say(words);
  });

/** What goes back to the AI: the missed ones too, without asking for each. */
export const sendRest = (missed: Note[]) =>
  attempt(async () => {
    const ids = new Set(missed.map((n) => n.id));
    for (const id of ids) {
      await getStore().updateNote(id, (n) =>
        canMove(n.status, 'reopened') ? { ...n, status: 'reopened' } : n,
      );
    }
    await reload();
    await copyNotes(data.value.notes.filter((n) => n.status === 'reopened'));
  });
