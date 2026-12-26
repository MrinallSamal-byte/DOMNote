import { useState } from 'preact/hooks';
import type { AppliesTo, Kind, Note, Status } from '../core/schema';
import { isForNextBrief } from '../core/status';
import { KIND_LABELS, NoteRow } from './common';
import { act, data, show } from './state';

const FILTERS: [string, Status[] | null][] = [
  ['All', null],
  ['To send', ['open', 'reopened']],
  ['Sent', ['sent']],
  ['To review', ['done', 'answered', 'needs_answer', 'not_done', 'missed']],
  ['Accepted', ['accepted']],
];

/** The same note box as on the page, for when the page steals the keyboard. */
function PageBoxForm() {
  const { tab } = data.value;
  const box = tab?.box;
  const [kind, setKind] = useState<Kind>(box?.kind ?? 'change');
  const [remark, setRemark] = useState(box?.remark ?? '');
  const [appliesTo, setAppliesTo] = useState<AppliesTo>('unset');
  if (!tab || !box) return null;
  const save = async () => {
    if (await act({ type: 'page/note-box', tabId: tab.id, kind, remark, appliesTo })) setRemark('');
  };
  return (
    <section class="card" aria-label="Note for the picked element">
      <h2>{box.title}</h2>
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
          placeholder="Or type your note here"
          maxLength={4000}
          value={remark}
          onInput={(e) => setRemark(e.currentTarget.value)}
        />
      </p>
      {box.similar > 1 && (
        <div class="row">
          <button
            type="button"
            aria-pressed={appliesTo === 'this'}
            onClick={() => setAppliesTo('this')}
          >
            Just this one
          </button>
          <button
            type="button"
            aria-pressed={appliesTo === 'all-similar'}
            onClick={() => setAppliesTo('all-similar')}
          >
            All {box.similar} like this
          </button>
        </div>
      )}
      <div class="row">
        <button type="button" class="primary" disabled={!remark.trim()} onClick={() => void save()}>
          Save note
        </button>
      </div>
    </section>
  );
}

function byPage(notes: Note[]): [string, Note[]][] {
  const groups = new Map<string, Note[]>();
  for (const note of notes) {
    const page = note.target === 'site' ? 'Whole site' : note.page.routeKey;
    groups.set(page, [...(groups.get(page) ?? []), note]);
  }
  return [...groups];
}

export function NotesView() {
  const { project, notes, tab } = data.value;
  const [filter, setFilter] = useState('All');
  const wanted = FILTERS.find(([name]) => name === filter)?.[1];
  const shown = wanted ? notes.filter((n) => wanted.includes(n.status)) : notes;
  const toSend = notes.filter(isForNextBrief).length;
  const origins = project?.origins ?? [];
  const local = origins.some((o) =>
    /^(https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[^/]+\.localhost)|file:|chrome-extension:)/.test(
      o,
    ),
  );

  return (
    <>
      <PageBoxForm />
      {origins.every((o) => o.startsWith('chrome-extension:')) && origins.length > 0 && (
        <p class="muted">This is the practice project. Delete it in Settings when you are done.</p>
      )}
      {project && !local && project.devOrigins.length === 0 && (
        <p class="muted">DOMNote can't change this site. The brief is for whoever has its code.</p>
      )}
      <div class="row">
        {tab && (
          <button type="button" onClick={() => void act({ type: 'page/pick', tabId: tab.id })}>
            Add note on this page
          </button>
        )}
      </div>
      <fieldset class="row plain-group">
        <legend class="visually-hidden">Show</legend>
        {FILTERS.map(([name]) => (
          <button
            key={name}
            type="button"
            aria-pressed={filter === name}
            onClick={() => setFilter(name)}
          >
            {name}
          </button>
        ))}
      </fieldset>
      {shown.length === 0 && (
        <p class="muted">
          {notes.length === 0
            ? 'No notes yet. Click the DOMNote icon on your site and pick something.'
            : 'Nothing here.'}
        </p>
      )}
      {byPage(shown).map(([page, list]) => (
        <section key={page}>
          <h3>
            {page} · {list.length}
          </h3>
          {list.map((note) => (
            <NoteRow key={note.id} note={note} />
          ))}
        </section>
      ))}
      <div class="sticky row">
        <button
          type="button"
          class="primary grow"
          disabled={toSend === 0}
          onClick={() => show({ name: 'brief' })}
        >
          Make brief ({toSend})
        </button>
      </div>
    </>
  );
}
