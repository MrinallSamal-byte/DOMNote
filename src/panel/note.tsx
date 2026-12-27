import { useState } from 'preact/hooks';
import type { Kind, Note } from '../core/schema';
import { canMove, isForNextBrief, STATUS_LABELS } from '../core/status';
import { Menu, type MenuItem } from '../ui/menu';
import { KIND_PLACEHOLDER } from '../ui/words';
import { aboutOf, Back, changesOf, KindSelect, label, Picture, Standing } from './common';
import { copyNotes } from './hand';
import { act, data, getStore, message, say, show } from './state';

const when = (at: string) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function History({ note }: { note: Note }) {
  if (!note.history.length) return null;
  return (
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
  );
}

function Source({ note }: { note: Note }) {
  return (
    <>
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
    </>
  );
}

export function NoteView({ id }: { id: string }) {
  const { notes, project, tab } = data.value;
  const note = notes.find((n) => n.id === id);
  // Undefined until something is changed, so that a change made elsewhere shows.
  const [remark, setRemark] = useState<string>();
  const [kind, setKind] = useState<Kind>();
  if (!note) {
    return (
      <>
        <Back />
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
  const sendable = isForNextBrief(note);
  const items: MenuItem[] = [
    ...(sendable ? [{ text: 'Copy only this for AI', act: () => void copyNotes([note]) }] : []),
    ...(note.places.length > 0 && project?.origins.includes(tab?.origin ?? '')
      ? [
          {
            text: 'Pin again',
            hint: 'Click where it belongs now',
            act: () => {
              if (tab) void act({ type: 'page/repin', tabId: tab.id, noteId: note.id });
            },
          },
        ]
      : []),
    { text: 'Delete', danger: true, act: () => void remove() },
  ];

  return (
    <>
      <div class="row spread">
        <Back />
        <Menu name="More" items={items} />
      </div>
      <div class="row spread title">
        <h2>
          <span class="number">{note.number}</span> {name}
        </h2>
        <KindSelect kind={kind ?? note.kind} set={setKind} />
      </div>
      {(note.status !== 'open' || what) && (
        <p class="small under">
          <Standing note={note} />
          {what}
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
      {changed && goneOut && (
        <p class="small">This note has been sent. Saving a change reopens it for the next brief.</p>
      )}
      {note.imageId ? (
        <Picture id={note.imageId} alt={`Picture taken for ${label(note)}`} />
      ) : (
        <p class="small">
          {note.imageError ?? 'No picture.'} Press Show on page to take one if it is still open.
        </p>
      )}
      {note.attach === 'lost' && (
        <p class="say">
          Not found on the page the last time you looked. It still goes to the AI. Use Pin again to
          say where it belongs now.
        </p>
      )}
      <details>
        <summary>Details</summary>
        <Source note={note} />
        <History note={note} />
      </details>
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
              class="btn quiet"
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
              Show on page
            </button>
          )
        )}
      </div>
    </>
  );
}
