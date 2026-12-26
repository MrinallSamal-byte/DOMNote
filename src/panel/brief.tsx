import { useMemo, useRef, useState } from 'preact/hooks';
import { type BriefPart, buildBriefs, findOverlaps, label, screenshotName } from '../core/brief';
import type { Note, Project } from '../core/schema';
import { isForNextBrief } from '../core/status';
import { Icon } from '../ui/icons';
import { aboutText, Badge, Picture, remarkOf, Tab, Thumb } from './common';
import { briefPackage, download, slug } from './files';
import { data, getStore, message, reload, show } from './state';

function build(
  project: Project,
  notes: Note[],
  leftOut: Set<string>,
  mode: 'clipboard' | 'package',
  sequence: number,
) {
  const screenshots = new Map(
    notes.filter((n) => n.imageId && !leftOut.has(n.id)).map((n) => [n.id, screenshotName(n)]),
  );
  return buildBriefs({ project, notes, sequence, mode, screenshots });
}

export function BriefView({ only }: { only?: string }) {
  const { project, notes } = data.value;
  const [picked, setPicked] = useState(
    () => new Set(notes.filter(only ? (n) => n.id === only : isForNextBrief).map((n) => n.id)),
  );
  const [leftOut, setLeftOut] = useState(new Set<string>());
  /** Set once handed over: the same brief is then copied or saved again. */
  const [sent, setSent] = useState<{ sequence: number; notes: Note[] }>();
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const [looking, setLooking] = useState<Note>();
  const look = useRef<HTMLDivElement>(null);

  const chosen = sent?.notes ?? notes.filter((n) => picked.has(n.id));
  // Accepted and waiting notes cannot go out again from here.
  const choosable = notes.filter((n) => ['open', 'reopened', 'sent'].includes(n.status));
  const sequence = sent?.sequence ?? project?.nextBrief ?? 1;
  const preview = useMemo(() => {
    if (!project || !chosen.length) return { parts: [] as BriefPart[], error: '' };
    try {
      return { parts: build(project, chosen, leftOut, 'clipboard', sequence), error: '' };
    } catch (error) {
      return {
        parts: [] as BriefPart[],
        error: error instanceof Error ? error.message : 'No brief.',
      };
    }
  }, [
    project?.name,
    project?.key,
    chosen.map((n) => `${n.id}${n.updatedAt}`).join(),
    leftOut,
    sequence,
  ]);

  if (!project) return null;
  const overlaps = findOverlaps(chosen);

  const toggle = (set: Set<string>, id: string, keep: (next: Set<string>) => void) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    keep(next);
    setSent(undefined);
    setDone('');
  };

  /** Marks the notes as sent, once, after the text has safely left. */
  const commit = async (parts: BriefPart[]) => {
    if (sent) return true;
    const ok = await getStore().commitBriefs(project.id, sequence, parts);
    if (ok) setSent({ sequence, notes: chosen });
    else await reload();
    return ok;
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    message.value = '';
    try {
      await work();
    } catch (error) {
      message.value = error instanceof Error ? error.message : 'That did not work.';
    }
    setBusy(false);
  };

  const copy = (index: number) =>
    run(async () => {
      const parts = build(project, chosen, leftOut, 'clipboard', sequence);
      const part = parts[index];
      if (!part) return;
      await navigator.clipboard.writeText(part.text);
      if (!(await commit(parts))) {
        throw new Error('Another brief was made meanwhile. Press copy again.');
      }
      setDone(
        parts.length > 1
          ? `Copied brief ${index + 1} of ${parts.length}, ${part.id}.`
          : `Copied. ${part.id} is ready to paste.`,
      );
    });

  const save = () =>
    run(async () => {
      const parts = build(project, chosen, leftOut, 'package', sequence);
      const images = new Map<string, ArrayBuffer>();
      for (const note of chosen) {
        if (!note.imageId || leftOut.has(note.id)) continue;
        const image = await getStore().getImage(note.imageId);
        if (image) images.set(note.id, image.bytes);
      }
      const zips = parts.map((part) => ({
        name: `domnote-${slug(project.name)}-${part.id}.zip`,
        bytes: briefPackage(
          part,
          chosen.filter((n) => part.noteIds.includes(n.id)),
          images,
        ),
      }));
      if (!(await commit(parts))) {
        throw new Error('Another brief was made meanwhile. Press save again.');
      }
      for (const zip of zips) download(zip.bytes, zip.name, 'application/zip');
      setDone(
        `Saved ${zips.length === 1 ? 'the package' : `${zips.length} packages`} to your downloads.`,
      );
    });

  const pictured = chosen.filter((n) => n.imageId);
  const waiting = notes.filter(isForNextBrief);
  if (!choosable.length && !sent) {
    return (
      <div class="empty">
        <strong>Nothing to send</strong>
        <span>
          {notes.length
            ? 'Every note has been sent and answered. New and reopened notes show up here.'
            : 'Write a note first. It then shows up here.'}
        </span>
      </div>
    );
  }

  const saveButton = (
    <button
      type="button"
      class="btn"
      title="A zip with the brief and the pictures"
      disabled={busy || !preview.parts.length}
      onClick={() => void save()}
    >
      <Icon name="save" />
      Save package
    </button>
  );
  const pictures = pictured.length > 0 && (
    <>
      <p class="small">
        Copying sends words only. The package has the pictures too, so look at each one first.
      </p>
      <div class="pics">
        {pictured.map((note) => {
          const out = leftOut.has(note.id);
          return (
            <div key={note.id} class={out ? 'pic out' : 'pic'}>
              <button
                type="button"
                class="open"
                aria-label={`Look at the picture for ${label(note)}`}
                onClick={() => {
                  setLooking(looking?.id === note.id ? undefined : note);
                  requestAnimationFrame(() => look.current?.scrollIntoView({ block: 'nearest' }));
                }}
              >
                <Thumb id={note.imageId} />
              </button>
              <label>
                <input
                  type="checkbox"
                  aria-label={`Send the picture for ${label(note)}`}
                  checked={!out}
                  onChange={() => toggle(leftOut, note.id, setLeftOut)}
                />
                {label(note)}
              </label>
            </div>
          );
        })}
      </div>
      {looking && (
        <div ref={look}>
          <Picture id={looking.imageId} alt={`Picture for ${label(looking)}`} />
        </div>
      )}
    </>
  );

  return (
    <>
      {sent ? (
        <>
          <p class="say good" role="status">
            {done}
          </p>
          <ol class="steps">
            <li class="done">
              <span>
                The brief holds {sent.notes.length} {sent.notes.length === 1 ? 'note' : 'notes'},
                and asks the AI to answer for each one.
              </span>
            </li>
            <li>
              <span>
                Paste it into the AI that has your code, such as Claude Code, Cursor or Codex, and
                let it work.
              </span>
            </li>
            <li>
              <span>
                Copy its whole answer and paste it under Check. DOMNote shows what was done and what
                was missed.
              </span>
            </li>
          </ol>
        </>
      ) : (
        <>
          <div class="lines">
            <h2>Make brief</h2>
            <p class="muted">
              One text with everything the AI needs: your words, where each part is in the code or
              how to find it, and a checklist to answer.
            </p>
          </div>
          {choosable.length > waiting.length && waiting.length > 0 && (
            <p class="small">Notes sent before are not ticked. Tick one to send it again.</p>
          )}
          <div class="list">
            {choosable.map((note) => (
              <label key={note.id} class="pickrow">
                <input
                  type="checkbox"
                  aria-label={`${label(note)} ${remarkOf(note)}`}
                  checked={picked.has(note.id)}
                  onChange={() => toggle(picked, note.id, setPicked)}
                />
                <Tab note={note} />
                <span class="what">
                  <span class="remark">{remarkOf(note)}</span>
                  <span class="sub one">{aboutText(note)}</span>
                  {note.status !== 'open' && <Badge note={note} />}
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      {overlaps.length > 0 && !sent && (
        <div class="say" role="status">
          <strong>Do these fit together?</strong>
          {overlaps.map((group) => (
            <p key={group.map((n) => n.id).join()}>
              {group.map(label).join(' and ')} are on the same element.
            </p>
          ))}
        </div>
      )}
      {pictures && !sent && (
        <section class="page">
          <header>
            <h3>Pictures for the package</h3>
          </header>
          {pictures}
        </section>
      )}
      {pictures && sent && (
        <details>
          <summary>Send the pictures too</summary>
          <div class="page">
            {pictures}
            {saveButton}
          </div>
        </details>
      )}
      {preview.error && (
        <p class="say bad" role="alert">
          {preview.error}
        </p>
      )}
      {preview.parts.map((part) => (
        <details key={part.id}>
          <summary>
            Preview {part.id} · {part.noteIds.length} {part.noteIds.length === 1 ? 'note' : 'notes'}
          </summary>
          <pre>{part.text}</pre>
        </details>
      ))}
      <div class="foot">
        {sent && (
          <button type="button" class="btn main" onClick={() => show({ name: 'results' })}>
            Paste the reply
          </button>
        )}
        {preview.parts.map((part, i) => (
          <button
            key={part.id}
            type="button"
            class={sent ? 'btn' : 'btn main'}
            disabled={busy}
            onClick={() => void copy(i)}
          >
            <Icon name="copy" />
            {preview.parts.length === 1
              ? sent
                ? 'Copy again'
                : 'Copy for AI'
              : `Copy brief ${i + 1} of ${preview.parts.length}`}
          </button>
        ))}
        {(!sent || !pictures) && saveButton}
      </div>
    </>
  );
}
