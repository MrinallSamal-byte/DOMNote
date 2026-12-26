import { useState } from 'preact/hooks';
import { label } from '../core/brief';
import { askAgain, readReply, tally, tallyText } from '../core/result';
import type { Brief, Note, ResultStatus } from '../core/schema';
import { canMove, canTakeResult } from '../core/status';
import { Back, NoteRow } from './common';
import { data, getStore, message, show } from './state';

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
      <>
        <Back />
        <p class="muted">Make a brief first. Its reply is pasted here.</p>
      </>
    );
  }
  const notes = notesOf(brief);
  const replied = notes.some((n) => lastResult(n, brief.id));
  const gone = data.value.deleted.filter((n) => brief.noteIds.includes(n.id));
  const missed = notes.filter((n) => n.status === 'missed');
  const reopened = notes.filter((n) => n.status === 'reopened');

  const read = async () => {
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
    setText('');
  };

  const copyAsk = async () => {
    await navigator.clipboard.writeText(askAgain(brief.id));
    message.value = 'Copied. Send it to your AI agent.';
  };

  // A split brief has parts, and leaving this panel must not strand the ones not copied yet.
  const copyBrief = async () => {
    await navigator.clipboard.writeText(brief.text);
    message.value = `Copied ${brief.id} again.`;
  };

  const reopenMissed = async () => {
    for (const note of missed) {
      await getStore().updateNote(note.id, (n) =>
        canMove(n.status, 'reopened') ? { ...n, status: 'reopened' } : n,
      );
    }
  };

  return (
    <>
      <Back />
      <h2>Results</h2>
      {briefs.length > 1 && (
        <p>
          <label>
            Brief{' '}
            <select value={brief.id} onChange={(e) => setShownId(e.currentTarget.value)}>
              {briefs.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.id} · {b.noteIds.length}
                </option>
              ))}
            </select>
          </label>
        </p>
      )}
      <div class="row">
        <button type="button" onClick={() => void copyBrief()}>
          Copy {brief.id} again
        </button>
      </div>
      <textarea
        aria-label="The AI's reply"
        placeholder="Paste the AI's whole reply here"
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      <div class="row">
        <button type="button" class="primary" disabled={!text.trim()} onClick={() => void read()}>
          Read reply
        </button>
        <button type="button" aria-pressed={byHand} onClick={() => setByHand(!byHand)}>
          Mark by hand
        </button>
      </div>
      {problem && (
        <p class="error" role="alert">
          {problem}
        </p>
      )}
      {byHand && (
        <p>
          <button type="button" onClick={() => void copyAsk()}>
            Copy a request for the result block again
          </button>
        </p>
      )}
      {replied && (
        <p role="status" data-testid="tally">
          <strong>{tallyText(tally([...notes, ...gone], brief.id))}</strong>
        </p>
      )}
      {gone.length > 0 && (
        <p class="warn">Deleted after this brief was made: {gone.map(label).join(', ')}.</p>
      )}
      {ignored.length > 0 && <p class="muted">Ignored, not in this brief: {ignored.join(', ')}</p>}
      {ORDER.map((group) => {
        const list = notes.filter((n) => (lastResult(n, brief.id)?.status ?? 'waiting') === group);
        if (!list.length) return null;
        return (
          <section key={group}>
            <h3>
              {HEADINGS[group]} · {list.length}
            </h3>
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
                    extra={
                      <>
                        {result?.summary && <span class="sub">AI: {result.summary}</span>}
                        {result?.question && <span class="sub">Question: {result.question}</span>}
                        {noFile && <span class="sub">The AI named no file</span>}
                      </>
                    }
                  />
                  {byHand && canTakeResult(note.status) && (
                    <div class="row">
                      <button
                        type="button"
                        onClick={() => void markByHand(note.id, brief.id, 'done')}
                      >
                        {label(note)} done
                      </button>
                      <button
                        type="button"
                        onClick={() => void markByHand(note.id, brief.id, 'not_done')}
                      >
                        {label(note)} not done
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
      <div class="sticky row">
        {replied && (
          <button
            type="button"
            class="primary"
            onClick={() => show({ name: 'review', briefId: brief.id })}
          >
            Review
          </button>
        )}
        {missed.length > 0 && (
          <button type="button" onClick={() => void reopenMissed()}>
            Reopen all missed ({missed.length})
          </button>
        )}
        {reopened.length > 0 && (
          <button type="button" onClick={() => show({ name: 'brief', followUp: true })}>
            Make follow-up brief
          </button>
        )}
      </div>
    </>
  );
}
