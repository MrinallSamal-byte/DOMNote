// Packages, backups and imports. All of it happens in the panel, on a click.

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { BACKUP_VERSION, type Backup, readBackup } from '../core/backup';
import type { Brief, Note } from '../core/schema';
import { soundFiles } from '../core/zip';
import type { Store, StoredImage } from '../store/db';

const MAX_FILE = 30 * 1024 * 1024;
const MAX_TOTAL = 500 * 1024 * 1024;

export function download(bytes: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'project';

/** `brief.md`, `notes.json` and the pictures that were not left out. */
export function briefPackage(
  brief: Pick<Brief, 'id' | 'noteIds' | 'followUpTo'> & { text: string },
  notes: Note[],
  images: ReadonlyMap<string, ArrayBuffer>,
): Uint8Array {
  const files: Record<string, Uint8Array> = {
    'brief.md': strToU8(brief.text),
    'notes.json': strToU8(
      JSON.stringify(
        {
          format: 'domnote',
          version: 1,
          kind: 'brief',
          brief: { id: brief.id, noteIds: brief.noteIds, followUpTo: brief.followUpTo },
          notes,
        },
        null,
        2,
      ),
    ),
  };
  for (const note of notes) {
    const bytes = images.get(note.id);
    if (bytes) files[`screenshots/N${note.number}.webp`] = new Uint8Array(bytes);
  }
  return zipSync(files);
}

export async function backupFile(store: Store, projectId: string): Promise<Uint8Array> {
  const data = await store.exportProject(projectId);
  if (data.broken) {
    throw new Error(`${data.broken} notes could not be read, so no backup was made.`);
  }
  const files: Record<string, Uint8Array> = {};
  const images: Backup['images'] = data.images.map((image) => {
    const file = `images/${image.id}`;
    files[file] = new Uint8Array(image.bytes);
    return {
      id: image.id,
      noteId: image.noteId,
      type: image.type as Backup['images'][number]['type'],
      width: image.width,
      height: image.height,
      file,
      ...(image.mark ? { mark: image.mark } : {}),
    };
  });
  const backup: Backup = {
    format: 'domnote',
    version: BACKUP_VERSION,
    kind: 'backup',
    project: data.project,
    notes: data.notes,
    briefs: data.briefs,
    images,
  };
  files['project.json'] = strToU8(JSON.stringify(backup));
  return zipSync(files);
}

export async function importFile(store: Store, bytes: Uint8Array) {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        total += file.originalSize;
        return file.originalSize <= MAX_FILE && total <= MAX_TOTAL;
      },
    });
  } catch {
    throw new Error('That file is damaged and could not be opened.');
  }
  const json = files['project.json'];
  if (!json) throw new Error('That is not a DOMNote project file.');
  const sound = soundFiles(bytes, files);
  if (!sound.has('project.json')) {
    throw new Error('That file is damaged and could not be opened.');
  }
  const read = readBackup(strFromU8(json));
  if (!read.ok) throw new Error(read.reason);
  const images: StoredImage[] = read.backup.images.flatMap((meta) => {
    const data = files[meta.file];
    // A damaged picture stays out and is counted. The notes themselves are whole.
    if (!data || !sound.has(meta.file)) return [];
    const { file: _file, ...rest } = meta;
    return [{ ...rest, bytes: data.slice().buffer }];
  });
  const done = await store.importProject({ ...read.backup, images });
  // Said aloud: a backup that comes back without its pictures must not look whole.
  return { ...done, noPicture: read.backup.images.length - images.length };
}
