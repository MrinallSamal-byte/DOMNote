import { useState } from 'preact/hooks';
import { label } from '../core/brief';
import type { Kind, Note } from '../core/schema';
import { canMove, STATUS_LABELS } from '../core/status';
import { aboutOf, Back, Badge, changesOf, KIND_LABELS, Picture, remarkOf } from './common';
import { act, data, getStore, show } from './state';

const when = (at: string) => new Date(at).toLocaleString();

function History({ note }: { note: Note }) {
  if (!note.history.length) return null;
  return (
    <>
      <h3>History</h3>
      <ul class="plain">
        {note.history.map((entry, i) => (
          <li key={`${entry.at}-${i}`} class="card">
            <span class="sub">{when(entry.at)}</span>
            {entry.type === 'sent' && <>Sent in {entry.briefId}</>}
            {entry.type === 'followup' && <>You said: {entry.text}</>}
            {entry.type === 'result' && (
              <>
                {STATUS_LABELS[entry.status]}: {entry.summary || 'no summary'}
                {entry.question && <p>Question: {entry.question}</p>}
                {entry.files.length > 0 && <span class="sub">{entry.files.join(', ')}</span>}
              </>
            )}
          </li>
        ))}
      </ul>
    </>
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
              <dd>
                {place.source.rendered.file}:{place.source.rendered.line}
              </dd>
            </>
          )}
          {place.source.usedAt.map((loc) => (
            <>
              <dt>Used at</dt>
              <dd>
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
          <dd>{place.selector}</dd>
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
      </dl>
    </details>
  );
}

export function NoteView({ id }: { id: string }) {
  const note = data.value.notes.find((n) => n.id === id);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [remark, setRemark] = useState('');
  const [kind, setKind] = useState<Kind>('change');
  if (!note) {
    return (
      <>
        <Back />
        <p>That note is gone.</p>
      </>
    );
  }
  const goneOut = !['open', 'reopened'].includes(note.status);

  const edit = () => {
    setRemark(note.remark);
    setKind(note.kind);
    setEditing(true);
  };
  const saveEdit = async () => {
    await getStore().updateNote(note.id, (n) => ({
      ...n,
      remark,
      kind,
      // Changing a note that has gone out puts it back in the next brief.
      status:
        (remark !== n.remark || kind !== n.kind) && canMove(n.status, 'reopened')
          ? 'reopened'
          : n.status,
    }));
    setEditing(false);
  };
  const remove = async () => {
    await getStore().deleteNote(note.id);
    show({ name: 'notes' });
  };

  return (
    <>
      <Back />
      <div class="row spread">
        <h2>
          {label(note)} · {KIND_LABELS[note.kind]} · {aboutOf(note)}
        </h2>
        <Badge note={note} />
      </div>
      <Picture id={note.imageId} alt={`Picture taken for ${label(note)}`} />
      {!note.imageId && <p class="muted">{note.imageError ?? 'No picture.'}</p>}
      {editing ? (
        <div class="card">
          {goneOut && <p class="warn">This note has been sent. Saving a change reopens it.</p>}
          <div class="row">
            {(Object.keys(KIND_LABELS) as Kind[]).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
              >
                {KIND_LABELS[value]}
              </button>
            ))}
          </div>
          <p>
            <textarea
              aria-label="Your note"
              maxLength={4000}
              value={remark}
              onInput={(e) => setRemark(e.currentTarget.value)}
            />
          </p>
          <div class="row">
            <button
              type="button"
              class="primary"
              disabled={!remark.trim() && !note.textEdit && !note.tried?.length}
              onClick={() => void saveEdit()}
            >
              Save
            </button>
            <button type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <p class="card">{remarkOf(note)}</p>
          {note.remark &&
            changesOf(note).map((line) => (
              <p key={line} class="muted">
                {line}
              </p>
            ))}
        </>
      )}
      {note.attach === 'lost' && (
        <p class="warn">Not found on the page the last time you looked.</p>
      )}
      <div class="row">
        {!editing && (
          <button type="button" onClick={edit}>
            Edit
          </button>
        )}
        {note.target !== 'site' && (
          <button
            type="button"
            onClick={() => void act({ type: 'page/goto', noteId: note.id, takeNow: false })}
          >
            Go to page
          </button>
        )}
        {note.places.length > 0 &&
          data.value.project?.origins.includes(data.value.tab?.origin ?? '') && (
            <button
              type="button"
              onClick={() =>
                data.value.tab &&
                void act({ type: 'page/repin', tabId: data.value.tab.id, noteId: note.id })
              }
            >
              Pin again
            </button>
          )}
        {confirmDelete ? (
          <>
            <button type="button" class="danger" onClick={() => void remove()}>
              Yes, delete {label(note)}
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" class="danger" onClick={() => setConfirmDelete(true)}>
            Delete
          </button>
        )}
      </div>
      <Source note={note} />
      <History note={note} />
    </>
  );
}
