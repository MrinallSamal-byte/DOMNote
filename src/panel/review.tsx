import { useState } from 'preact/hooks';
import { label } from '../core/brief';
import type { Note } from '../core/schema';
import { canMove, STATUS_LABELS } from '../core/status';
import { aboutOf, Back, Badge, Picture, remarkOf } from './common';
import { lastResult, notesOf } from './results';
import { act, data, getStore, show } from './state';

const TO_REVIEW = ['done', 'answered', 'needs_answer', 'not_done'];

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
        <Back />
        <h2>Review</h2>
        <p>Nothing left to review.</p>
        {reopened > 0 && (
          <button
            type="button"
            class="primary"
            onClick={() => show({ name: 'brief', followUp: true })}
          >
            Make follow-up brief ({reopened})
          </button>
        )}
      </>
    );
  }
  const result = lastResult(note, brief.id);
  const accept = async () => {
    await getStore().updateNote(note.id, (n) =>
      canMove(n.status, 'accepted') ? { ...n, status: 'accepted' } : n,
    );
    setText('');
  };
  const back = async () => {
    await reopen(note, text);
    setText('');
  };
  const asking = note.status === 'needs_answer';

  return (
    <>
      <Back />
      <div class="row spread">
        <h2>
          {label(note)} · {aboutOf(note)}
        </h2>
        <Badge note={note} />
      </div>
      <p class="muted">{queue.length} left to review</p>
      <p class="card">{remarkOf(note)}</p>
      <p>
        <strong>AI:</strong> {result?.summary || STATUS_LABELS[note.status]}
      </p>
      {result?.question && <p class="warn">Question: {result.question}</p>}
      {result && result.files.length > 0 && <p class="muted">{result.files.join(', ')}</p>}
      <h3>Before</h3>
      <Picture id={note.imageId} alt={`${label(note)} before`} />
      {!note.imageId && <p class="muted">No picture.</p>}
      <h3>Now</h3>
      <Picture id={note.nowImageId} alt={`${label(note)} now`} />
      {!note.nowImageId && <p class="muted">Press Go to page to take a new picture.</p>}
      <div class="row">
        {note.target !== 'site' && (
          <button
            type="button"
            onClick={() => void act({ type: 'page/goto', noteId: note.id, takeNow: true })}
          >
            Go to page
          </button>
        )}
      </div>
      <p>
        <textarea
          aria-label={asking ? 'Your answer' : 'What is still wrong'}
          placeholder={asking ? 'Your answer' : 'What is still wrong? (optional)'}
          maxLength={4000}
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
        />
      </p>
      <div class="sticky row">
        {(note.status === 'done' || note.status === 'answered') && (
          <button type="button" class="primary" onClick={() => void accept()}>
            Accept
          </button>
        )}
        <button type="button" disabled={asking && !text.trim()} onClick={() => void back()}>
          {asking
            ? 'Send answer in follow-up'
            : note.status === 'not_done'
              ? 'Reopen'
              : 'Still wrong'}
        </button>
        <button type="button" onClick={() => setSkipped(skipped + 1)}>
          Skip
        </button>
      </div>
    </>
  );
}
