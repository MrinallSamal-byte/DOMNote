import { useMemo, useState } from 'preact/hooks';
import { type BriefPart, buildBriefs, findOverlaps, label, screenshotName } from '../core/brief';
import type { Note, Project } from '../core/schema';
import { isForNextBrief } from '../core/status';
import { Back, Picture, remarkOf } from './common';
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

export function BriefView() {
  const { project, notes } = data.value;
  const [picked, setPicked] = useState(
    () => new Set(notes.filter(isForNextBrief).map((n) => n.id)),
  );
  const [leftOut, setLeftOut] = useState(new Set<string>());
  /** Set once handed over: the same brief is then copied or saved again. */
  const [sent, setSent] = useState<{ sequence: number; notes: Note[] }>();
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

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

  if (!project) return <Back />;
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
      setDone(`Copied ${part.id}. Paste it into your AI agent.`);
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

  return (
    <>
      <Back />
      <h2>Make brief</h2>
      {!sent && (
        <ul class="plain">
          {choosable.map((note) => (
            <li key={note.id}>
              <label class="check">
                <input
                  type="checkbox"
                  checked={picked.has(note.id)}
                  onChange={() => toggle(picked, note.id, setPicked)}
                />
                <span>
                  <strong>{label(note)}</strong> {remarkOf(note)}
                  {note.status === 'sent' && (
                    <span class="sub">Already sent, no reply pasted yet</span>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {overlaps.length > 0 && (
        <div class="warn" role="status">
          <strong>Check for contradictions.</strong>
          {overlaps.map((group) => (
            <p key={group.map((n) => n.id).join()}>
              {group.map(label).join(' and ')} are on the same element.
            </p>
          ))}
        </div>
      )}
      {chosen.some((n) => n.imageId) && (
        <>
          <h3>Pictures. Look at each one before it leaves.</h3>
          {chosen
            .filter((n) => n.imageId)
            .map((note) => (
              <div key={note.id} class="card">
                <Picture id={note.imageId} alt={`Picture for ${label(note)}`} />
                <label class="check">
                  <input
                    type="checkbox"
                    checked={leftOut.has(note.id)}
                    onChange={() => toggle(leftOut, note.id, setLeftOut)}
                  />
                  <span>Leave this picture out ({label(note)})</span>
                </label>
              </div>
            ))}
        </>
      )}
      {preview.error && <p class="error">{preview.error}</p>}
      {preview.parts.map((part) => (
        <details key={part.id}>
          <summary>
            Preview {part.id} · {part.noteIds.length} {part.noteIds.length === 1 ? 'note' : 'notes'}
          </summary>
          <pre>{part.text}</pre>
        </details>
      ))}
      {done && (
        <p role="status">
          {done}{' '}
          <button type="button" onClick={() => show({ name: 'results' })}>
            Paste the reply
          </button>
        </p>
      )}
      <div class="sticky row">
        {preview.parts.map((part, i) => (
          <button
            key={part.id}
            type="button"
            class="primary grow"
            disabled={busy}
            onClick={() => void copy(i)}
          >
            {preview.parts.length === 1
              ? 'Copy for AI'
              : `Copy brief ${i + 1} of ${preview.parts.length}`}
          </button>
        ))}
        <button type="button" disabled={busy || !preview.parts.length} onClick={() => void save()}>
          Save package
        </button>
      </div>
    </>
  );
}
