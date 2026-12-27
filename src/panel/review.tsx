import { useState } from 'preact/hooks';
import { label } from '../core/brief';
import type { Note } from '../core/schema';
import { canMove, STATUS_LABELS } from '../core/status';
import { Icon } from '../ui/icons';
import { aboutText, Back, Picture, remarkOf } from './common';
import { count, sendRest } from './hand';
import { lastResult, notesOf, TO_REVIEW } from './results';
import { act, data, getStore, say, show } from './state';

export async function reopen(note: Note, text: string) {
  await getStore().updateNote(note.id, (n) => {
    if (!canMove(n.status, 'reopened')) return n;
    const history = text.trim()
      ? [
          ...n.history,
          { at: new Date().toISOString(), type: 'followup' as const, text: text.trim() },
        ]
      : n.history;
    return { ...n, status: 'reopened', history };
  });
}

/** Every answer that waits for a look, or only those of one brief. */
export function ReviewView({ briefId }: { briefId?: string }) {
  const { briefs, notes } = data.value;
  const brief = briefs.find((b) => b.id === briefId);
  const [text, setText] = useState('');
  const [skipped, setSkipped] = useState(0);
  const queue = (brief ? notesOf(brief) : notes).filter((n) => TO_REVIEW.includes(n.status));
  const place = skipped % Math.max(1, queue.length);
  const note = queue[place];
  const back = <Back to={{ name: 'results', ...(briefId ? { briefId } : {}) }} text="Results" />;

  if (!note) {
    const missed = (brief ? notesOf(brief) : notes).filter((n) => n.status === 'missed');
    const again = missed.length + notes.filter((n) => n.status === 'reopened').length;
    return (
      <>
        {back}
        <div class="empty">
          <strong>All reviewed</strong>
          <span>
            {again > 0 ? `${count(again)} still to go back to the AI.` : 'Everything is settled.'}
          </span>
        </div>
        <div class="foot">
          {again > 0 ? (
            <button type="button" class="btn main" onClick={() => void sendRest(missed)}>
              <Icon name="copy" />
              Copy {count(again)} for AI again
            </button>
          ) : (
            <button type="button" class="btn main" onClick={() => show({ name: 'notes' })}>
              Back to the notes
            </button>
          )}
        </div>
      </>
    );
  }
  const result = lastResult(note, brief?.id);
  const undoTo = (was: Note) => () =>
    getStore()
      .updateNote(was.id, (n) => ({ ...n, status: was.status, history: was.history }))
      .then(() => undefined);
  const accept = async () => {
    await getStore().updateNote(note.id, (n) =>
      canMove(n.status, 'accepted') ? { ...n, status: 'accepted' } : n,
    );
    setText('');
    say(`${label(note)} accepted`, undoTo(note));
  };
  const sendBack = async () => {
    await reopen(note, text);
    setText('');
    say(`${label(note)} goes back to the AI`, undoTo(note));
  };
  const asking = note.status === 'needs_answer';
  const claims = note.status === 'done' || note.status === 'answered';

  return (
    <>
      <div class="row spread">
        {back}
        <span class="small">{queue.length} left</span>
      </div>
      <h2>
        <span class="number">{note.number}</span> {remarkOf(note)}
      </h2>
      <p class="small under">{aboutText(note)}</p>
      <div class="says">
        <span class={claims ? 'small' : 'small warn'}>
          {STATUS_LABELS[note.status]}
          {result?.files.length ? ` · ${result.files.join(', ')}` : ''}
        </span>
        {result?.summary && <p>{result.summary}</p>}
        {result?.question && <p>{result.question}</p>}
      </div>
      {(note.imageId || note.nowImageId) && (
        <div class="pair">
          {note.imageId && (
            <figure>
              <Picture id={note.imageId} alt={`${label(note)} before`} />
              <figcaption>Before</figcaption>
            </figure>
          )}
          {note.nowImageId && (
            <figure>
              <Picture id={note.nowImageId} alt={`${label(note)} now`} />
              <figcaption>Now</figcaption>
            </figure>
          )}
        </div>
      )}
      {note.target !== 'site' && (
        <button
          type="button"
          class="btn soft start"
          onClick={() => void act({ type: 'page/goto', noteId: note.id, takeNow: true })}
        >
          Look at the page
        </button>
      )}
      <textarea
        aria-label={asking ? 'Your answer' : 'What is still wrong'}
        placeholder={asking ? 'Your answer' : 'Still wrong? Say what.'}
        maxLength={4000}
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      {/* Words mean that it goes back. Without any there is only one thing left to say. */}
      <div class="foot">
        {claims && !text.trim() ? (
          <button type="button" class="btn main" onClick={() => void accept()}>
            Accept
          </button>
        ) : (
          <button
            type="button"
            class="btn main"
            disabled={asking && !text.trim()}
            onClick={() => void sendBack()}
          >
            {asking ? 'Answer' : claims ? 'Still wrong' : 'Try again'}
          </button>
        )}
        {queue.length > 1 && (
          <button type="button" class="btn quiet" onClick={() => setSkipped(place + 1)}>
            Skip
          </button>
        )}
      </div>
    </>
  );
}
