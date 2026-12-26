// The project file used to move or merge notes. Everything in an imported file is untrusted.

import { z } from 'zod';
import { briefSchema, LIMITS, noteSchema, projectSchema, rectSchema } from './schema';

export const BACKUP_VERSION = 1;

export const imageMetaSchema = z.object({
  id: z.string().max(60),
  noteId: z.string().max(60),
  type: z.enum(['image/webp', 'image/png', 'image/jpeg']),
  width: z.number().int().min(1).max(10_000),
  height: z.number().int().min(1).max(10_000),
  file: z.string().max(200),
  mark: rectSchema.optional(),
});

export const backupSchema = z.object({
  format: z.literal('domnote'),
  version: z.number().int(),
  kind: z.literal('backup'),
  project: projectSchema,
  notes: z.array(noteSchema).max(LIMITS.notesPerFile),
  briefs: z.array(briefSchema).max(2000),
  images: z.array(imageMetaSchema).max(LIMITS.notesPerFile * 2),
});
export type Backup = z.infer<typeof backupSchema>;

const headerSchema = z.object({
  format: z.literal('domnote'),
  version: z.number(),
  kind: z.string(),
});

export function readBackup(
  json: string,
): { ok: true; backup: Backup } | { ok: false; reason: string } {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'That file is damaged and could not be read.' };
  }
  const header = headerSchema.safeParse(value);
  if (!header.success) return { ok: false, reason: 'That is not a DOMNote project file.' };
  if (header.data.version > BACKUP_VERSION) {
    return { ok: false, reason: 'That file was made by a newer DOMNote. Update this one first.' };
  }
  const parsed = backupSchema.safeParse(value);
  if (!parsed.success) return { ok: false, reason: 'That file holds data DOMNote cannot read.' };
  return { ok: true, backup: parsed.data };
}
