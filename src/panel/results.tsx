import { useState } from 'preact/hooks';
import { label } from '../core/brief';
import { askAgain, readReply, tally, tallyText } from '../core/result';
import type { Brief, Note, ResultStatus } from '../core/schema';
import { canMove, canTakeResult } from '../core/status';
import { Icon } from '../ui/icons';
import { NoteRow } from './common';
import { data, getStore, say, show } from './state';

/** Notes with an answer to look at. */
export const TO_REVIEW: string[] = ['done', 'answered', 'needs_answer', 'not_done'];

const ORDER: (ResultStatus | 'waiting')[] = [
  'missed',
  'needs_answer',
  'not_done',
  'waiting',
  'done',
  'answered',
];
const HEADINGS: Record<ResultStatus | 'waiting', string> = {
  missed: 'Missed',
  needs_answer: 'Needs your answer',
  not_done: 'Not done',
  waiting: 'No reply yet',
  done: 'Done',
  answered: 'Answered',
};

export const lastResult = (note: Note, briefId: string) => {
  const entry = [...note.history]
    .reverse()
    .find((h) => h.type === 'result' && h.briefId === briefId);
  return entry?.type === 'result' ? entry : undefined;
};

export const notesOf = (brief: Brief): Note[] =>
  data.value.notes.filter((n) => brief.noteIds.includes(n.id));

export async function markByHand(noteId: string, briefId: string, status: 'done' | 'not_done') {
  await getStore().updateNote(noteId, (note) => {
    if (!canTakeResult(note.status)) return note;
    return {
      ...note,
      status: status === 'done' && note.kind === 'ask' ? 'answered' : status,
      history: [
        ...note.history.filter((h) => !(h.type === 'result' && h.briefId === briefId)),
        {
          at: new Date().toISOString(),
          type: 'result',
          briefId,
          status: status === 'done' && note.kind === 'ask' ? 'answered' : status,
          summary: 'Marked by hand',
          files: [],
        },
      ],
    };
  });
}

export function ResultsView({ briefId }: { briefId?: string }) {
  const { briefs, project } = data.value;
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const [ignored, setIgnored] = useState<string[]>([]);
  const [shownId, setShownId] = useState(briefId);
  const [byHand, setByHand] = useState(false);
  const brief = briefs.find((b) => b.id === shownId) ?? briefs[briefs.length - 1];

  if (!brief) {
    return (
      <div class="empty">
        <strong>Nothing to check yet</strong>
        <span>Make a brief and give it to your AI. Its reply is pasted here.</span>
      </div>
    );
  }
  const notes = notesOf(brief);
  const replied = notes.some((n) => lastResult(n, brief.id));
  const gone = data.value.deleted.filter((n) => brief.noteIds.includes(n.id));
  const missed = notes.filter((n) => n.status === 'missed');
  const reopened = notes.filter((n) => n.status === 'reopened');
  const toReview = notes.filter((n) => TO_REVIEW.includes(n.status)).length;

  const read = async (text: string) => {
    setProblem('');
    setIgnored([]);
    const outcome = readReply(text);
    if (!outcome.ok) {
      setProblem(outcome.reason);
      setByHand(true);
      return;
    }
    const target = await getStore().findBrief(outcome.reply.brief);
    if (!target) {
      setProblem(`DOMNote has no brief called ${outcome.reply.brief.slice(0, 40)}.`);
      return;
    }
    if (target.projectId !== project?.id) {
      const other = await getStore().getProject(target.projectId);
      setProblem(
        `That reply is for ${target.id}, which belongs to the project “${other?.name ?? 'another'}”.`,
      );
      return;
    }
    const applied = await getStore().recordReply(target, outcome.reply.entries);
    setShownId(target.id);
    setIgnored(applied.ignored);
    setByHand(false);
    setText('');
  };

  const copyAsk = async () => {
    await navigator.clipboard.writeText(askAgain(brief.id));
    say('Copied. Send it to your AI.');
  };

  // A split brief has parts, and leaving this panel must not strand the ones not copied yet.
  const copyBrief = async () => {
    await navigator.clipboard.writeText(brief.text);
    say(`Copied ${brief.id} again`);
  };

  const reopenMissed = async () => {
    for (const note of missed) {
      await getStore().updateNote(note.id, (n) =>
        canMove(n.status, 'reopened') ? { ...n, status: 'reopened' } : n,
      );
    }
  };

  const count = tally([...notes, ...gone], brief.id);
  const all = notes.length + gone.length;
  const good = notes.filter((n) => {
    const status = lastResult(n, brief.id)?.status;
    return status === 'done' || status === 'answered';
  }).length;
  const bad = notes.filter((n) => {
    const status = lastResult(n, brief.id)?.status;
    return status && status !== 'done' && status !== 'answered';
  }).length;
  const paste = (
    <>
      <textarea
        aria-label="The AI's reply"
        placeholder="Paste the AI's whole reply here"
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
        onPaste={(e) => {
          // A pasted reply that can be read needs no button.
          const pasted = e.clipboardData?.getData('text') ?? '';
          if (text.trim() || !readReply(pasted).ok) return;
          e.preventDefault();
          void read(pasted);
        }}
      />
      <div class="row">
        <button
          type="button"
          class={replied ? 'btn' : 'btn main'}
          disabled={!text.trim()}
          onClick={() => void read(text)}
        >
          Read reply
        </button>
        <button
          type="button"
          class="btn quiet"
          aria-pressed={byHand}
          onClick={() => setByHand(!byHand)}
        >
          Mark by hand
        </button>
      </div>
      {problem && (
        <div class="say bad" role="alert">
          <span>{problem}</span>
        </div>
      )}
      {byHand && (
        <p class="small">
          Tick off each note below, or{' '}
          <button type="button" class="link" onClick={() => void copyAsk()}>
            copy a request for the missing block
          </button>{' '}
          and send that to your AI.
        </p>
      )}
    </>
  );

  return (
    <>
      <div class="row spread">
        <h2>Check the work</h2>
        {briefs.length > 1 ? (
          <select
            aria-label="Brief"
            style={{ width: 'auto' }}
            value={brief.id}
            onChange={(e) => setShownId(e.currentTarget.value)}
          >
            {[...briefs].reverse().map((b) => (
              <option key={b.id} value={b.id}>
                {b.id} · {b.noteIds.length} {b.noteIds.length === 1 ? 'note' : 'notes'}
              </option>
            ))}
          </select>
        ) : (
          <span class="small">{brief.id}</span>
        )}
      </div>
      {replied ? (
        <>
          <div class="block" role="status">
            <strong data-testid="tally">{tallyText(count)}</strong>
            <div class="bar3" aria-hidden="true">
              <span style={{ width: `${(good / all) * 100}%` }} />
              <span class="bad" style={{ width: `${(bad / all) * 100}%` }} />
            </div>
          </div>
          <details open={!!problem || byHand}>
            <summary>Paste another reply</summary>
            <div class="page">{paste}</div>
          </details>
        </>
      ) : (
        paste
      )}
      {gone.length > 0 && (
        <p class="say">Deleted after this brief was made: {gone.map(label).join(', ')}.</p>
      )}
      {ignored.length > 0 && <p class="small">Ignored, not in this brief: {ignored.join(', ')}</p>}
      {ORDER.map((group) => {
        const list = notes.filter((n) => (lastResult(n, brief.id)?.status ?? 'waiting') === group);
        if (!list.length) return null;
        return (
          <section key={group} class="page">
            <header>
              <h3>
                {HEADINGS[group]} · {list.length}
              </h3>
            </header>
            <div class="list">
              {list.map((note) => {
                const result = lastResult(note, brief.id);
                const noFile =
                  result?.status === 'done' &&
                  !result.files.length &&
                  note.kind !== 'ask' &&
                  result.summary !== 'Marked by hand';
                return (
                  <div key={note.id}>
                    <NoteRow
                      note={note}
                      said={note.status === (group === 'waiting' ? 'sent' : group)}
                      extra={
                        <>
                          {result?.summary && <span class="sub">AI: {result.summary}</span>}
                          {result?.question && <span class="sub">Question: {result.question}</span>}
                          {noFile && <span class="sub">The AI named no file</span>}
                        </>
                      }
                    />
                    {byHand && canTakeResult(note.status) && (
                      <div class="row" style={{ padding: '0 12px 11px 48px' }}>
                        <button
                          type="button"
                          class="btn"
                          onClick={() => void markByHand(note.id, brief.id, 'done')}
                        >
                          {label(note)} done
                        </button>
                        <button
                          type="button"
                          class="btn"
                          onClick={() => void markByHand(note.id, brief.id, 'not_done')}
                        >
                          {label(note)} not done
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      <div class="row">
        {/* A split brief has parts, and each can be had again. */}
        <button type="button" class="btn quiet" onClick={() => void copyBrief()}>
          <Icon name="copy" />
          Copy {brief.id} again
        </button>
      </div>
      {(toReview > 0 || missed.length > 0 || reopened.length > 0) && (
        <div class="foot">
          {toReview > 0 && (
            <button
              type="button"
              class="btn main"
              onClick={() => show({ name: 'review', briefId: brief.id })}
            >
              Review ({toReview})
            </button>
          )}
          {missed.length > 0 && (
            <button
              type="button"
              class={toReview ? 'btn' : 'btn main'}
              onClick={() => void reopenMissed()}
            >
              Reopen all missed ({missed.length})
            </button>
          )}
          {reopened.length > 0 && (
            <button
              type="button"
              class={toReview || missed.length ? 'btn' : 'btn main'}
              onClick={() => show({ name: 'brief' })}
            >
              Make follow-up brief ({reopened.length})
            </button>
          )}
        </div>
      )}
    </>
  );
}
