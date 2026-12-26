import { useState } from 'preact/hooks';
import type { Kind, Note } from '../core/schema';
import { canMove, isForNextBrief, STATUS_LABELS } from '../core/status';
import { Icon } from '../ui/icons';
import { KIND_PLACEHOLDER } from '../ui/words';
import { aboutOf, Back, Badge, changesOf, KindChoice, label, Picture, Tab } from './common';
import { act, data, getStore, message, say, show } from './state';

const when = (at: string) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function History({ note }: { note: Note }) {
  if (!note.history.length) return null;
  return (
    <details>
      <summary>History</summary>
      <ul class="plain">
        {note.history.map((entry, i) => (
          <li key={`${entry.at}-${i}`}>
            {entry.type === 'sent' && <>Sent in {entry.briefId}</>}
            {entry.type === 'followup' && <>You said: {entry.text}</>}
            {entry.type === 'result' && (
              <>
                {STATUS_LABELS[entry.status]}: {entry.summary || 'no summary'}
                {entry.question && <p>Question: {entry.question}</p>}
                {entry.files.length > 0 && <span class="sub">{entry.files.join(', ')}</span>}
              </>
            )}
            <span class="sub">{when(entry.at)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Source({ note }: { note: Note }) {
  return (
    <details>
      <summary>Details</summary>
      {note.places.map((place, i) => (
        <dl key={`${place.selector}-${i}`}>
          <dt>Element</dt>
          <dd>{place.label}</dd>
          {place.source.rendered && (
            <>
              <dt>Written at</dt>
              <dd class="code">
                {place.source.rendered.file}:{place.source.rendered.line}
              </dd>
            </>
          )}
          {place.source.usedAt.map((loc) => (
            <>
              <dt>Used at</dt>
              <dd class="code">
                {loc.file}:{loc.line}
              </dd>
            </>
          ))}
          {place.source.components.length > 0 && (
            <>
              <dt>Components</dt>
              <dd>{place.source.components.join(' > ')}</dd>
            </>
          )}
          <dt>Selector</dt>
          <dd class="code">{place.selector}</dd>
          {place.similar > 1 && (
            <>
              <dt>Look-alikes</dt>
              <dd>
                number {place.index} of {place.similar}
              </dd>
            </>
          )}
        </dl>
      ))}
      <dl>
        <dt>Page</dt>
        <dd>{note.page.url}</dd>
        <dt>Screen</dt>
        <dd>
          {note.screen.width} × {note.screen.height}
          {note.screen.mode === 'around' ? ', only around this size' : ''}
        </dd>
        <dt>Noted</dt>
        <dd>{when(note.createdAt)}</dd>
      </dl>
    </details>
  );
}

export function NoteView({ id }: { id: string }) {
  const { notes, project, tab } = data.value;
  const at = notes.findIndex((n) => n.id === id);
  const note = notes[at];
  // Undefined until something is changed, so that a change made elsewhere shows.
  const [remark, setRemark] = useState<string>();
  const [kind, setKind] = useState<Kind>();
  if (!note) {
    return (
      <>
        <div class="row">
          <Back />
        </div>
        <p>That note is gone.</p>
      </>
    );
  }
  const goneOut = !['open', 'reopened'].includes(note.status);
  const words = remark ?? note.remark;
  const changed = words !== note.remark || (kind ?? note.kind) !== note.kind;
  const { name, kind: what } = aboutOf(note);

  const saveEdit = async () => {
    try {
      await getStore().updateNote(note.id, (n) => ({
        ...n,
        remark: words,
        kind: kind ?? n.kind,
        // Changing a note that has gone out puts it back in the next brief.
        status:
          (words !== n.remark || (kind ?? n.kind) !== n.kind) && canMove(n.status, 'reopened')
            ? 'reopened'
            : n.status,
      }));
      setRemark(undefined);
      setKind(undefined);
      say(`${label(note)} saved`);
    } catch (error) {
      message.value = error instanceof Error ? error.message : 'The change could not be saved.';
    }
  };
  const remove = async () => {
    await getStore().deleteNote(note.id);
    show({ name: 'notes' });
    say(`${label(note)} deleted`, () => getStore().restoreNote(note.id));
  };
  const go = (to: number) => {
    const next = notes[to];
    return (
      <button
        type="button"
        class="btn quiet square"
        aria-label={to < at ? 'Previous note' : 'Next note'}
        disabled={!next}
        onClick={() => next && show({ name: 'note', id: next.id })}
      >
        <Icon name={to < at ? 'back' : 'next'} />
      </button>
    );
  };

  return (
    <>
      <div class="row spread">
        <Back />
        <div class="row tight">
          <span class="small">
            {at + 1} of {notes.length}
          </span>
          {go(at - 1)}
          {go(at + 1)}
        </div>
      </div>
      <div class="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <Tab note={note} />
        <div class="grow">
          <h2 style={{ fontSize: '16px', lineHeight: '22px', overflowWrap: 'anywhere' }}>{name}</h2>
          {what && <span class="small">{what}</span>}
        </div>
        {note.status !== 'open' && <Badge note={note} />}
      </div>
      {note.imageId ? (
        <Picture id={note.imageId} alt={`Picture taken for ${label(note)}`} />
      ) : (
        <p class="small">
          {note.imageError ?? 'No picture.'} Press Show on page to take one if it is still open.
        </p>
      )}
      <textarea
        aria-label="Your note"
        placeholder={KIND_PLACEHOLDER[kind ?? note.kind]}
        maxLength={4000}
        value={words}
        onInput={(e) => setRemark(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && changed) void saveEdit();
        }}
      />
      {changesOf(note).length > 0 && (
        <ul class="plain small">
          {changesOf(note).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <KindChoice kind={kind ?? note.kind} set={setKind} />
      {changed && goneOut && (
        <p class="say">This note has been sent. Saving a change reopens it for the next brief.</p>
      )}
      {note.attach === 'lost' && (
        <p class="say">
          Not found on the page the last time you looked. The note still goes into the brief. Use
          Pin again to say where it belongs now.
        </p>
      )}
      <div class="row tight">
        {note.places.length > 0 && project?.origins.includes(tab?.origin ?? '') && (
          <button
            type="button"
            class="btn quiet"
            onClick={() => tab && void act({ type: 'page/repin', tabId: tab.id, noteId: note.id })}
          >
            <Icon name="pin" />
            Pin again
          </button>
        )}
        {isForNextBrief(note) && (
          <button
            type="button"
            class="btn quiet"
            title="Make a brief with this note alone"
            onClick={() => show({ name: 'brief', only: note.id })}
          >
            <Icon name="copy" />
            Send only this
          </button>
        )}
        <button type="button" class="btn quiet danger" onClick={() => void remove()}>
          <Icon name="trash" />
          Delete
        </button>
      </div>
      <Source note={note} />
      <History note={note} />
      <div class="foot">
        {changed ? (
          <>
            <button
              type="button"
              class="btn main"
              disabled={!words.trim() && !note.textEdit && !note.tried?.length}
              onClick={() => void saveEdit()}
            >
              Save
            </button>
            <button
              type="button"
              class="btn"
              onClick={() => {
                setRemark(undefined);
                setKind(undefined);
              }}
            >
              Cancel
            </button>
          </>
        ) : (
          note.target !== 'site' && (
            <button
              type="button"
              class="btn main"
              onClick={() => void act({ type: 'page/goto', noteId: note.id, takeNow: false })}
            >
              <Icon name="goto" />
              Show on page
            </button>
          )
        )}
      </div>
    </>
  );
}
