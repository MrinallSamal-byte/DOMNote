import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { inline, label, STYLE_NAMES } from '../core/brief';
import type { Kind, Note } from '../core/schema';
import { STATUS_LABELS } from '../core/status';
import type { StoredImage } from '../store/db';
import { Icon } from '../ui/icons';
import { drawThumb } from '../ui/thumb';
import { KIND_HINTS, KIND_LABELS, nameParts } from '../ui/words';
import { getStore, show, type View } from './state';

/** A short name for the thing a note is about, and what sort of thing it is. */
export function aboutOf(note: Note): { name: string; kind: string } {
  if (note.target === 'site') return { name: 'Whole site', kind: '' };
  if (note.target === 'page') return { name: 'Whole page', kind: '' };
  if (note.target === 'area') return { name: 'An area', kind: '' };
  const place = note.places.find((p) => !p.isParent) ?? note.places[0];
  if (note.target === 'text') return { name: place?.quote?.text ?? '', kind: 'Selected words' };
  if (note.target === 'elements') return { name: `${note.places.length} parts`, kind: '' };
  return nameParts(place?.label ?? 'Part of the page');
}

export const aboutText = (note: Note): string => {
  const { name, kind } = aboutOf(note);
  return kind ? `${name} · ${kind}` : name;
};

/** The changes a note carries besides its words. */
export const changesOf = (note: Note): string[] => [
  ...(note.textEdit ? [`“${note.textEdit.from}” → “${note.textEdit.to}”`] : []),
  ...(note.tried ?? []).map(
    (change) => `${STYLE_NAMES[change.property]} ${change.from} → ${change.to}`,
  ),
];

export const remarkOf = (note: Note): string => note.remark.trim() || changesOf(note).join(', ');

/** How a note stands, in a word before its name. A note nobody has sent yet says nothing. */
export function Standing({ note }: { note: Pick<Note, 'status'> }) {
  if (note.status === 'open') return null;
  const bad = ['missed', 'not_done', 'needs_answer'].includes(note.status);
  return (
    <>
      <span class={bad ? 'status warn' : 'status'}>{STATUS_LABELS[note.status]}</span>
      {' · '}
    </>
  );
}

/** Reads a picture from the database, and again when another takes its place. */
function useImage(id: string | undefined): StoredImage | undefined {
  const [image, setImage] = useState<StoredImage>();
  useEffect(() => {
    let gone = false;
    setImage(undefined);
    if (id) {
      void getStore()
        .getImage(id)
        .then((found) => {
          if (!gone) setImage(found);
        })
        .catch(() => undefined);
    }
    return () => {
      gone = true;
    };
  }, [id]);
  return image;
}

/** A small view with the noted part in the middle. */
export function Thumb({ id }: { id: string | undefined }) {
  const image = useImage(id);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    // A picture that will not draw is only a missing preview.
    if (image && canvas.current) void drawThumb(canvas.current, image).catch(() => undefined);
  }, [image]);
  return id ? <canvas ref={canvas} class="thumb" /> : null;
}

/** The whole picture. A press shows it large. */
export function Picture({ id, alt }: { id: string | undefined; alt: string }) {
  const image = useImage(id);
  const [url, setUrl] = useState<string>();
  const look = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!image) {
      setUrl(undefined);
      return;
    }
    const made = URL.createObjectURL(new Blob([image.bytes], { type: image.type }));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [image]);
  if (!url) return null;
  return (
    <>
      <button
        type="button"
        class="shot"
        title="Show it large"
        onClick={() => look.current?.showModal()}
      >
        <img src={url} alt={alt} />
      </button>
      <dialog ref={look} class="look" aria-label={alt}>
        <img src={url} alt={alt} />
        <button type="button" class="btn" onClick={() => look.current?.close()}>
          <Icon name="close" />
          Close
        </button>
      </dialog>
    </>
  );
}

/** `said` is for a list whose heading already tells how the note stands. */
export function NoteRow(props: { note: Note; extra?: ComponentChildren; said?: boolean }) {
  const { note, extra, said } = props;
  return (
    <button type="button" class="note" onClick={() => show({ name: 'note', id: note.id })}>
      {/* Read out as the brief writes it. */}
      <span class="number" role="img" aria-label={label(note)}>
        {note.number}
      </span>
      <span class="what">
        <span class="remark">{inline(remarkOf(note), 240).replace(/\\([\\|])/g, '$1')}</span>
        {extra ?? (
          <span class="sub">
            {!said && <Standing note={note} />}
            {note.kind !== 'change' && `${KIND_LABELS[note.kind]} · `}
            {aboutText(note)}
          </span>
        )}
        {note.attach === 'lost' && <span class="sub warn">Not found on the page now</span>}
        {note.attach === 'maybe' && <span class="sub warn">Check its place on the page</span>}
      </span>
      <Thumb id={note.imageId} />
    </button>
  );
}

export function KindSelect({ kind, set }: { kind: Kind; set: (kind: Kind) => void }) {
  return (
    <select
      class="plain"
      aria-label="Kind of note"
      title={KIND_HINTS[kind]}
      value={kind}
      onChange={(e) => set(e.currentTarget.value as Kind)}
    >
      {(Object.keys(KIND_LABELS) as Kind[]).map((value) => (
        <option key={value} value={value}>
          {KIND_LABELS[value]}
        </option>
      ))}
    </select>
  );
}

export function Back({ to = { name: 'notes' }, text = 'Notes' }: { to?: View; text?: string }) {
  return (
    <button type="button" class="btn quiet back" onClick={() => show(to)}>
      <Icon name="back" />
      {text}
    </button>
  );
}

export { label };
