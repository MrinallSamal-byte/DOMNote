import { useState } from 'preact/hooks';
import { label } from '../core/brief';
import { askAgain, readReply, tally, tallyText } from '../core/result';
import type { Brief, Note, ResultStatus } from '../core/schema';
import { canTakeResult, STATUS_LABELS } from '../core/status';
import { Icon } from '../ui/icons';
import { Menu, type MenuItem } from '../ui/menu';
import { NoteRow } from './common';
import { copyAgain, count, sendRest } from './hand';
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

/** What the AI said last, about this brief or about any. */
export const lastResult = (note: Note, briefId?: string) => {
  const entry = [...note.history]
    .reverse()
    .find((h) => h.type === 'result' && (!briefId || h.briefId === briefId));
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
  const [pasting, setPasting] = useState(false);
  const brief = briefs.find((b) => b.id === shownId) ?? briefs[briefs.length - 1];
  if (!brief) return null;

  const notes = notesOf(brief);
  const replied = notes.some((n) => lastResult(n, brief.id));
  const gone = data.value.deleted.filter((n) => brief.noteIds.includes(n.id));
  const missed = notes.filter((n) => n.status === 'missed');
  const again = missed.length + data.value.notes.filter((n) => n.status === 'reopened').length;
  const toReview = notes.filter((n) => TO_REVIEW.includes(n.status)).length;
  // A long brief goes out in parts, made in the same moment.
  const parts = briefs.filter((b) => b.createdAt === brief.createdAt);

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
    setPasting(false);
    setText('');
  };

  const copyAsk = async () => {
    await navigator.clipboard.writeText(askAgain(brief.id));
    say('Copied. Send it to your AI');
  };

  const open = !replied || pasting;
  const items: MenuItem[] = [
    ...(replied ? [{ text: 'Paste another reply', act: () => setPasting(true) }] : []),
    { text: 'Mark by hand', checked: byHand, act: () => setByHand(!byHand) },
    ...(notes.some((n) => n.imageId)
      ? [
          {
            text: 'Send pictures too',
            hint: 'As a zip file',
            act: () => show({ name: 'brief', pictures: true, briefId: brief.id }),
          },
        ]
      : []),
    {
      text: 'Copy the brief again',
      hint: brief.id,
      act: () => void copyAgain(brief, `Copied ${brief.id} again`),
    },
  ];

  return (
    <>
      <div class="row spread">
        {briefs.length > 1 ? (
          <select
            class="plain"
            aria-label="Brief"
            value={brief.id}
            onChange={(e) => setShownId(e.currentTarget.value)}
          >
            {[...briefs].reverse().map((b) => (
              <option key={b.id} value={b.id}>
                {b.id} · {count(b.noteIds.length)}
              </option>
            ))}
          </select>
        ) : (
          <span class="small">
            {brief.id} · {count(brief.noteIds.length)}
          </span>
        )}
        <Menu name="More" items={items} />
      </div>
      {replied ? (
        <div role="status">
          <h2 data-testid="tally">{tallyText(tally([...notes, ...gone], brief.id))}</h2>
        </div>
      ) : (
        <div class="lines">
          <h2>Now paste it into your AI</h2>
          <p class="lead">
            Give it to the one that has your code. When it is done, paste its whole answer here.
          </p>
        </div>
      )}
      {parts.length > 1 && !replied && (
        <div class="row">
          {parts.map((part, i) => (
            <button
              key={part.id}
              type="button"
              class="btn soft"
              onClick={() => void copyAgain(part, `Copied part ${i + 1} of ${parts.length}`)}
            >
              Copy part {i + 1} of {parts.length}
            </button>
          ))}
        </div>
      )}
      {open && (
        <textarea
          class="tall"
          aria-label="The AI's reply"
          placeholder="Paste the answer"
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
      )}
      {problem && (
        <p class="say" role="alert">
          {problem}
        </p>
      )}
      {byHand && (
        <p class="small">
          Tick off each note below, or{' '}
          <button type="button" class="link" onClick={() => void copyAsk()}>
            copy a request for the missing part
          </button>{' '}
          and send that to your AI.
        </p>
      )}
      {gone.length > 0 && (
        <p class="small">Deleted after this brief was made: {gone.map(label).join(', ')}.</p>
      )}
      {ignored.length > 0 && <p class="small">Ignored, not in this brief: {ignored.join(', ')}</p>}
      {(replied || byHand) &&
        ORDER.map((group) => {
          const list = notes.filter(
            (n) => (lastResult(n, brief.id)?.status ?? 'waiting') === group,
          );
          if (!list.length) return null;
          return (
            <section key={group}>
              <h3 class={['missed', 'needs_answer', 'not_done'].includes(group) ? 'warn' : ''}>
                {HEADINGS[group]} · {list.length}
              </h3>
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
                            {note.status !== (group === 'waiting' ? 'sent' : group) && (
                              <span class="sub">{STATUS_LABELS[note.status]}</span>
                            )}
                            {(result?.question || result?.summary) && (
                              <span class="sub">{result.question || result.summary}</span>
                            )}
                            {noFile && <span class="sub">The AI named no file</span>}
                          </>
                        }
                      />
                      {byHand && canTakeResult(note.status) && (
                        <div class="row byhand">
                          <button
                            type="button"
                            class="btn soft"
                            aria-label={`${label(note)} done`}
                            onClick={() => void markByHand(note.id, brief.id, 'done')}
                          >
                            Done
                          </button>
                          <button
                            type="button"
                            class="btn soft"
                            aria-label={`${label(note)} not done`}
                            onClick={() => void markByHand(note.id, brief.id, 'not_done')}
                          >
                            Not done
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
      {/* One thing at a time: read what was pasted, look at what was done, send the rest. */}
      {text.trim() ? (
        <div class="foot">
          <button type="button" class="btn main" onClick={() => void read(text)}>
            Read reply
          </button>
        </div>
      ) : toReview > 0 ? (
        <div class="foot">
          <button
            type="button"
            class="btn main"
            onClick={() => show({ name: 'review', briefId: brief.id })}
          >
            Review {toReview}
          </button>
        </div>
      ) : (
        again > 0 && (
          <div class="foot">
            <button type="button" class="btn main" onClick={() => void sendRest(missed)}>
              <Icon name="copy" />
              Copy {count(again)} for AI again
            </button>
          </div>
        )
      )}
    </>
  );
}
