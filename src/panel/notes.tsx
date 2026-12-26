import { useEffect, useState } from 'preact/hooks';
import type { PageBox } from '../core/messages';
import { hasLocalOrigin } from '../core/project';
import type { AppliesTo, Kind, Note, Status } from '../core/schema';
import { isForNextBrief } from '../core/status';
import { Icon } from '../ui/icons';
import { KIND_PLACEHOLDER, nameParts } from '../ui/words';
import { aboutText, KindChoice, label, NoteRow, remarkOf } from './common';
import { Keys } from './start';
import { act, data, show } from './state';

const FILTERS: [string, Status[] | null][] = [
  ['All', null],
  ['To send', ['open', 'reopened']],
  ['Sent', ['sent']],
  ['To check', ['done', 'answered', 'needs_answer', 'not_done', 'missed']],
  ['Accepted', ['accepted']],
];

/** Below this, looking is faster than searching. */
const SEARCH_FROM = 8;

/** The same note box as on the page, for when the page steals the keyboard. */
function BoxForm({ tabId, box }: { tabId: number; box: NonNullable<PageBox> }) {
  const [kind, setKind] = useState<Kind>(box.kind);
  const [remark, setRemark] = useState(box.remark);
  const [appliesTo, setAppliesTo] = useState<AppliesTo>('unset');
  // The kind can also be changed on the page.
  useEffect(() => setKind(box.kind), [box.kind]);
  const save = async () => {
    if (await act({ type: 'page/note-box', tabId, kind, remark, appliesTo })) setRemark('');
  };
  const { name, kind: what } = nameParts(box.title);
  return (
    <section class="block" aria-label="Note for the picked element">
      <div>
        <h3>{name}</h3>
        <span class="small">{what ? `${what}, picked on the page` : 'Picked on the page'}</span>
      </div>
      <textarea
        aria-label="Your note"
        placeholder={`${KIND_PLACEHOLDER[kind]} Type here or on the page.`}
        maxLength={4000}
        value={remark}
        onInput={(e) => setRemark(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && remark.trim()) void save();
        }}
      />
      <KindChoice kind={kind} set={setKind} />
      {box.similar > 1 && (
        <fieldset class="choice" aria-label="Which ones">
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
        </fieldset>
      )}
      <button type="button" class="btn main" disabled={!remark.trim()} onClick={() => void save()}>
        Save note
      </button>
    </section>
  );
}

export function PageBoxForm() {
  const { tab } = data.value;
  if (!tab?.box) return null;
  // Started afresh for another note, and when the page hands over what was typed there.
  return <BoxForm key={`${tab.box.id}|${tab.box.remark}`} tabId={tab.id} box={tab.box} />;
}

/** By page, with the page in view first and the rest as they were noted. */
function byPage(notes: Note[], here: string): [string, Note[]][] {
  const groups = new Map<string, Note[]>();
  for (const note of notes) {
    const page = note.target === 'site' ? 'Whole site' : note.page.routeKey;
    groups.set(page, [...(groups.get(page) ?? []), note]);
  }
  return [...groups].sort(([a], [b]) => Number(b === here) - Number(a === here));
}

const matches = (note: Note, words: string): boolean => {
  const text = `${label(note)} ${remarkOf(note)} ${aboutText(note)} ${note.page.routeKey}`;
  return words
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.toLowerCase().includes(word));
};

export function NotesView() {
  const { project, notes, tab } = data.value;
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const offered = FILTERS.map(([name, wanted]) => ({
    name,
    wanted,
    count: wanted ? notes.filter((n) => wanted.includes(n.status)).length : notes.length,
  })).filter((f) => !f.wanted || f.count > 0);
  const wanted = offered.find((f) => f.name === filter)?.wanted;
  const shown = notes.filter(
    (n) => (!wanted || wanted.includes(n.status)) && (!search.trim() || matches(n, search.trim())),
  );
  const toSend = notes.filter(isForNextBrief).length;
  const origins = project?.origins ?? [];
  const here = tab && origins.includes(tab.origin) ? tab.route : '';
  const local =
    hasLocalOrigin({ origins }) || origins.some((o) => o.startsWith('chrome-extension:'));

  return (
    <>
      {origins.every((o) => o.startsWith('chrome-extension:')) && origins.length > 0 && (
        <p class="small">This is the practice project. Delete it in Settings when you are done.</p>
      )}
      {/* Said once, before there is much work in it. */}
      {project && !local && project.devOrigins.length === 0 && notes.length <= 3 && (
        <p class="small">DOMNote can't change this site. The brief is for whoever has its code.</p>
      )}
      {(offered.length > 2 || notes.length >= SEARCH_FROM) && (
        <div class="row">
          {notes.length >= SEARCH_FROM && (
            <input
              type="search"
              class="grow"
              aria-label="Find a note"
              placeholder="Find a note"
              value={search}
              onInput={(e) => setSearch(e.currentTarget.value)}
            />
          )}
          {/* With all notes at the same point there is nothing to choose between. */}
          {offered.length > 2 && (
            <select
              class="grow"
              aria-label="Show"
              value={wanted ? filter : 'All'}
              onChange={(e) => setFilter(e.currentTarget.value)}
            >
              {offered.map(({ name, count }) => (
                <option key={name} value={name}>
                  {name} ({count})
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {shown.length === 0 &&
        (notes.length === 0 ? (
          <div class="empty">
            <strong>No notes yet</strong>
            <span>
              Hold <Keys /> on your site and click what should change.
            </span>
          </div>
        ) : (
          <p class="muted">Nothing fits that.</p>
        ))}
      {byPage(shown, here).map(([page, list]) => (
        <section key={page} class="page">
          <header>
            <h3>{page === '/' ? 'Home page' : page}</h3>
            {page === here && <span class="small">the page beside this</span>}
          </header>
          <div class="list">
            {list.map((note) => (
              <NoteRow key={note.id} note={note} />
            ))}
          </div>
        </section>
      ))}
      <div class="foot">
        <button
          type="button"
          class="btn main"
          disabled={toSend === 0}
          onClick={() => show({ name: 'brief' })}
        >
          Make brief ({toSend})
        </button>
        {tab && (
          <button
            type="button"
            class="btn"
            title="Pick a part of the page without holding keys"
            onClick={() => void act({ type: 'page/pick', tabId: tab.id })}
          >
            <Icon name="pick" />
            Add note
          </button>
        )}
      </div>
    </>
  );
}
