import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { inline, label, STYLE_NAMES } from '../core/brief';
import type { Note } from '../core/schema';
import { STATUS_LABELS } from '../core/status';
import { getStore, show } from './state';

export const KIND_LABELS = { change: 'Change', fix: 'Fix', ask: 'Ask' } as const;

/** A short name for the thing a note is about. */
export function aboutOf(note: Note): string {
  if (note.target === 'site') return 'Whole site';
  if (note.target === 'page') return 'Whole page';
  if (note.target === 'area') return 'An area';
  const place = note.places.find((p) => !p.isParent) ?? note.places[0];
  if (note.target === 'text') return `Text “${place?.quote?.text ?? ''}”`;
  if (note.target === 'elements') return `${note.places.length} elements`;
  return place?.label ?? 'Element';
}

/** The changes a note carries besides its words. */
export const changesOf = (note: Note): string[] => [
  ...(note.textEdit ? [`“${note.textEdit.from}” → “${note.textEdit.to}”`] : []),
  ...(note.tried ?? []).map(
    (change) => `${STYLE_NAMES[change.property]} ${change.from} → ${change.to}`,
  ),
];

export const remarkOf = (note: Note): string => note.remark.trim() || changesOf(note).join(', ');

export function Badge({ note }: { note: Pick<Note, 'status'> }) {
  return <span class={`badge ${note.status}`}>{STATUS_LABELS[note.status]}</span>;
}

/** A picture from the database. */
export function Picture({
  id,
  alt,
  small,
}: {
  id: string | undefined;
  alt: string;
  small?: boolean;
}) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let made: string | undefined;
    let gone = false;
    setUrl(undefined);
    if (id) {
      void getStore()
        .getImage(id)
        .then((image) => {
          if (!image || gone) return;
          made = URL.createObjectURL(new Blob([image.bytes], { type: image.type }));
          setUrl(made);
        });
    }
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);
  if (!url) return null;
  return <img class={small ? 'thumb' : 'shot'} src={url} alt={alt} />;
}

export function NoteRow({ note, extra }: { note: Note; extra?: ComponentChildren }) {
  return (
    <button type="button" class="note" onClick={() => show({ name: 'note', id: note.id })}>
      <span class="number">{label(note)}</span>
      <span class="what">
        {inline(remarkOf(note), 140).replace(/\\([\\|])/g, '$1')}
        <span class="sub">
          {KIND_LABELS[note.kind]} · {aboutOf(note)}
          {note.attach === 'lost' && ' · not found on the page'}
          {note.attach === 'maybe' && ' · check the pin'}
        </span>
        {extra}
      </span>
      <Badge note={note} />
      <Picture id={note.imageId} alt="" small />
    </button>
  );
}

export function Back() {
  return (
    <button type="button" onClick={() => show({ name: 'notes' })}>
      ← Notes
    </button>
  );
}
