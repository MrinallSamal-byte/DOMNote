import { useState } from 'preact/hooks';
import { label } from '../core/brief';
import type { Note } from '../core/schema';
import { canMove, STATUS_LABELS } from '../core/status';
import { Icon } from '../ui/icons';
import { aboutText, Badge, Picture, remarkOf, Tab } from './common';
import { lastResult, notesOf, TO_REVIEW } from './results';

export { TO_REVIEW };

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

export function ReviewView({ briefId }: { briefId?: string }) {
  const { briefs } = data.value;
  const brief = briefs.find((b) => b.id === briefId) ?? briefs[briefs.length - 1];
  const [text, setText] = useState('');
  const [skipped, setSkipped] = useState(0);
  const queue = brief ? notesOf(brief).filter((n) => TO_REVIEW.includes(n.status)) : [];
  const note = queue[skipped % Math.max(1, queue.length)];
  const reopened = data.value.notes.filter((n) => n.status === 'reopened').length;

  if (!brief || !note) {
    return (
      <>
        <div class="empty">
          <strong>Nothing left to review.</strong>
          <span>
            {reopened > 0
              ? `${reopened} ${reopened === 1 ? 'note goes' : 'notes go'} back to the AI in the next brief.`
              : 'Everything in this brief is settled.'}
          </span>
        </div>
        <div class="foot">
          {reopened > 0 ? (
            <button type="button" class="btn main" onClick={() => show({ name: 'brief' })}>
              Make follow-up brief ({reopened})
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
  const result = lastResult(note, brief.id);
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
  const back = async () => {
    await reopen(note, text);
    setText('');
    say(`${label(note)} goes into the next brief`, undoTo(note));
  };
  const asking = note.status === 'needs_answer';
  const place = skipped % queue.length;

  return (
    <>
      <div class="row spread">
        <button
          type="button"
          class="btn quiet"
          onClick={() => show({ name: 'results', briefId: brief.id })}
        >
          <Icon name="back" />
          All results
        </button>
        <span class="small">{queue.length} left to review</span>
      </div>
      <div class="block">
        <div class="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <Tab note={note} />
          <span class="what">
            <strong>{remarkOf(note)}</strong>
            <span class="sub one">{aboutText(note)}</span>
          </span>
        </div>
      </div>
      <div class={`say ${asking ? '' : 'info'}`}>
        <div class="row">
          <Badge note={note} />
          <b>What the AI says</b>
        </div>
        <span>{result?.summary || STATUS_LABELS[note.status]}</span>
        {result?.question && <b>Question: {result.question}</b>}
        {result && result.files.length > 0 && <span class="small">{result.files.join(', ')}</span>}
      </div>
      <div class="pair">
        <figure>
          <figcaption>Before</figcaption>
          <Picture id={note.imageId} alt={`${label(note)} before`} />
          {!note.imageId && <div class="none">No picture</div>}
        </figure>
        <figure>
          <figcaption>Now</figcaption>
          <Picture id={note.nowImageId} alt={`${label(note)} now`} />
          {!note.nowImageId && <div class="none">Look at the page to take one</div>}
        </figure>
      </div>
      {note.target !== 'site' && (
        <button
          type="button"
          class="btn"
          onClick={() => void act({ type: 'page/goto', noteId: note.id, takeNow: true })}
        >
          <Icon name="goto" />
          Look at the page
        </button>
      )}
      <textarea
        aria-label={asking ? 'Your answer' : 'What is still wrong'}
        placeholder={asking ? 'Your answer' : 'Not right yet? Say what is still wrong.'}
        maxLength={4000}
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      <div class="foot">
        {(note.status === 'done' || note.status === 'answered') && (
          <button
            type="button"
            class={text.trim() ? 'btn' : 'btn main'}
            onClick={() => void accept()}
          >
            <Icon name="check" />
            Accept
          </button>
        )}
        <button
          type="button"
          class={text.trim() || asking || note.status === 'not_done' ? 'btn main' : 'btn'}
          disabled={asking && !text.trim()}
          onClick={() => void back()}
        >
          {asking ? 'Answer' : note.status === 'not_done' ? 'Reopen' : 'Still wrong'}
        </button>
        {queue.length > 1 && (
          <button type="button" class="btn quiet" onClick={() => setSkipped(place + 1)}>
            Skip
          </button>
        )}
      </div>
    </>
  );
}
