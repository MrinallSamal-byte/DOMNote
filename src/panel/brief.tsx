// Choosing what goes out, for when it is not simply everything: some of the notes, or the
// pictures as well.

import { useMemo, useState } from 'preact/hooks';
import { findOverlaps, label } from '../core/brief';
import type { Note } from '../core/schema';
import { isForNextBrief } from '../core/status';
import { Icon } from '../ui/icons';
import { aboutText, Back, Picture, remarkOf, Standing } from './common';
import { buildParts, copyNotes, count, picturedText, saveAgain, saveNotes } from './hand';
import { data } from './state';

/** Two remarks on one thing may contradict each other, and only their writer knows. */
export function Overlaps({ notes }: { notes: Note[] }) {
  const overlaps = findOverlaps(notes);
  if (!overlaps.length) return null;
  return (
    <p class="small" role="note">
      {overlaps.map((group) => group.map(label).join(' and ')).join(', ')}{' '}
      {overlaps.length === 1 ? 'are' : 'are each'} about the same part. Do they fit together?
    </p>
  );
}

/** With `briefId` it is about one that has gone out, and only its pictures are chosen. */
export function BriefView(props: { pictures?: boolean; briefId?: string }) {
  const { project, notes, briefs } = data.value;
  const sent = briefs.find((b) => b.id === props.briefId);
  const [picked, setPicked] = useState(
    () => new Set(sent?.noteIds ?? notes.filter(isForNextBrief).map((n) => n.id)),
  );
  const [leftOut, setLeftOut] = useState(new Set<string>());
  const [pictures, setPictures] = useState(!!props.pictures);
  const [busy, setBusy] = useState(false);

  const chosen = notes.filter((n) => picked.has(n.id));
  // Accepted and waiting notes cannot go out again from here.
  const choosable = sent
    ? chosen.filter((n) => n.imageId)
    : notes.filter((n) => ['open', 'reopened', 'sent'].includes(n.status));
  const text = useMemo(() => {
    if (!project || !chosen.length) return { parts: [], error: '' };
    if (sent) return { parts: [{ ...sent, text: picturedText(sent, chosen, leftOut) }], error: '' };
    try {
      return {
        parts: buildParts(project, chosen, pictures ? 'package' : 'clipboard', leftOut),
        error: '',
      };
    } catch (error) {
      return { parts: [], error: error instanceof Error ? error.message : 'No brief.' };
    }
  }, [project, chosen.map((n) => `${n.id}${n.updatedAt}`).join(), leftOut, pictures]);

  const toggle = (set: Set<string>, id: string, keep: (next: Set<string>) => void) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    keep(next);
  };
  const go = async () => {
    setBusy(true);
    if (sent) await saveAgain(sent, chosen, leftOut);
    else await (pictures ? saveNotes(chosen, leftOut) : copyNotes(chosen));
    setBusy(false);
  };

  return (
    <>
      {sent ? <Back to={{ name: 'results', briefId: sent.id }} text="Results" /> : <Back />}
      <h2>{sent ? 'Choose the pictures' : 'Choose what to send'}</h2>
      {!sent && (
        <label class="check">
          <input
            type="checkbox"
            checked={pictures}
            onChange={(e) => setPictures(e.currentTarget.checked)}
          />
          With pictures, as a zip file
        </label>
      )}
      <div class="list">
        {choosable.map((note) => (
          <div key={note.id} class="pickrow">
            {sent ? (
              <p>{remarkOf(note)}</p>
            ) : (
              <label class="check">
                <input
                  type="checkbox"
                  aria-label={`${label(note)} ${remarkOf(note)}`}
                  checked={picked.has(note.id)}
                  onChange={() => toggle(picked, note.id, setPicked)}
                />
                <span class="what">
                  <span class="remark">{remarkOf(note)}</span>
                  <span class="sub">
                    <Standing note={note} />
                    {aboutText(note)}
                  </span>
                </span>
              </label>
            )}
            {/* What a picture shows is easily forgotten, so each is seen before it leaves. */}
            {pictures && note.imageId && picked.has(note.id) && (
              <div class={leftOut.has(note.id) ? 'pic out' : 'pic'}>
                <Picture id={note.imageId} alt={`Picture for ${label(note)}`} />
                <label class="check small">
                  <input
                    type="checkbox"
                    aria-label={`Send the picture for ${label(note)}`}
                    checked={!leftOut.has(note.id)}
                    onChange={() => toggle(leftOut, note.id, setLeftOut)}
                  />
                  Send this picture
                </label>
              </div>
            )}
          </div>
        ))}
      </div>
      {!sent && <Overlaps notes={chosen} />}
      {text.error && (
        <p class="say" role="alert">
          {text.error}
        </p>
      )}
      {text.parts.length > 0 && (
        <details>
          <summary>Read the text first</summary>
          {text.parts.map((part) => (
            <pre key={part.id}>{part.text}</pre>
          ))}
        </details>
      )}
      <div class="foot">
        <button
          type="button"
          class="btn main"
          disabled={busy || !text.parts.length}
          onClick={() => void go()}
        >
          <Icon name={pictures ? 'save' : 'copy'} />
          {pictures ? `Save ${count(chosen.length)}` : `Copy ${count(chosen.length)} for AI`}
        </button>
      </div>
    </>
  );
}
