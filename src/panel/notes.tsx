import { useEffect, useState } from 'preact/hooks';
import type { PageBox } from '../core/messages';
import { hasLocalOrigin } from '../core/project';
import type { AppliesTo, Kind, Note } from '../core/schema';
import { isForNextBrief } from '../core/status';
import { Icon } from '../ui/icons';
import { Menu } from '../ui/menu';
import { KIND_PLACEHOLDER, nameParts } from '../ui/words';
import { Overlaps } from './brief';
import { aboutText, KindSelect, label, NoteRow, remarkOf } from './common';
import { copyNotes, count } from './hand';
import { TO_REVIEW } from './results';
import { Keys } from './start';
import { act, data, show } from './state';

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
  return (
    <section class="form" aria-label="Note for the picked element">
      <div class="row spread">
        <strong class="one">{nameParts(box.title).name}</strong>
        <KindSelect kind={kind} set={setKind} />
      </div>
      <textarea
        aria-label="Your note"
        placeholder={KIND_PLACEHOLDER[kind]}
        maxLength={4000}
        value={remark}
        onInput={(e) => setRemark(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && remark.trim()) void save();
        }}
      />
      <div class="row spread">
        {box.similar > 1 ? (
          <label class="check">
            <input
              type="checkbox"
              checked={appliesTo === 'all-similar'}
              onChange={(e) => setAppliesTo(e.currentTarget.checked ? 'all-similar' : 'this')}
            />
            All {box.similar} like this
          </label>
        ) : (
          <span />
        )}
        <button
          type="button"
          class="btn main"
          disabled={!remark.trim()}
          onClick={() => void save()}
        >
          Save
        </button>
      </div>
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
  const { project, notes, tab, briefs } = data.value;
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const words = search.trim();
  const shown = notes.filter((n) => !words || matches(n, words));
  // What is settled steps aside, but a search looks there too.
  const active = shown.filter((n) => words || n.status !== 'accepted');
  const accepted = words ? [] : shown.filter((n) => n.status === 'accepted');
  const waiting = notes.filter(isForNextBrief);
  const toReview = notes.filter((n) => TO_REVIEW.includes(n.status)).length;
  const origins = project?.origins ?? [];
  const here = tab && origins.includes(tab.origin) ? tab.route : '';
  const local =
    hasLocalOrigin({ origins }) || origins.some((o) => o.startsWith('chrome-extension:'));
  const pages = byPage(active, here);

  if (!notes.length) {
    return (
      <div class="empty">
        <strong>No notes yet</strong>
        <span>
          Hold <Keys /> on your site and click what should change.
        </span>
      </div>
    );
  }
  const copy = async () => {
    setBusy(true);
    await copyNotes(waiting);
    setBusy(false);
  };
  return (
    <>
      {/* Said once, before there is much work in it. */}
      {!local && project?.devOrigins.length === 0 && notes.length <= 3 && (
        <p class="small">DOMNote can't change this site. The brief is for whoever has its code.</p>
      )}
      {notes.length >= SEARCH_FROM && (
        <label class="search">
          <Icon name="search" />
          <input
            type="search"
            aria-label="Find a note"
            placeholder="Find a note"
            value={search}
            onInput={(e) => setSearch(e.currentTarget.value)}
          />
        </label>
      )}
      {active.length === 0 && words && <p class="small">Nothing fits that.</p>}
      {pages.map(([page, list]) => (
        <section key={page}>
          {(pages.length > 1 || page !== here) && <h3>{page === '/' ? 'Home page' : page}</h3>}
          <div class="list">
            {list.map((note) => (
              <NoteRow key={note.id} note={note} />
            ))}
          </div>
        </section>
      ))}
      {accepted.length > 0 && (
        <details>
          <summary>Accepted · {accepted.length}</summary>
          <div class="list">
            {accepted.map((note) => (
              <NoteRow key={note.id} note={note} said />
            ))}
          </div>
        </details>
      )}
      <Overlaps notes={waiting} />
      {/* The next step, whatever it is. */}
      {waiting.length > 0 ? (
        <div class="foot">
          <button type="button" class="btn main" disabled={busy} onClick={() => void copy()}>
            <Icon name="copy" />
            Copy {count(waiting.length)} for AI
          </button>
          <Menu
            name="Other ways to send"
            items={[
              { text: 'Choose notes', act: () => show({ name: 'brief' }) },
              {
                text: 'Send pictures too',
                hint: 'As a zip file',
                act: () => show({ name: 'brief', pictures: true }),
              },
            ]}
          />
        </div>
      ) : toReview > 0 ? (
        <div class="foot">
          <button type="button" class="btn main" onClick={() => show({ name: 'review' })}>
            Review {toReview}
          </button>
        </div>
      ) : (
        briefs.length > 0 &&
        notes.some((n) => n.status === 'sent' || n.status === 'missed') && (
          <div class="foot">
            <button type="button" class="btn main" onClick={() => show({ name: 'results' })}>
              {notes.some((n) => n.status === 'sent') ? 'Paste the reply' : 'See what was missed'}
            </button>
          </div>
        )
      )}
    </>
  );
}
