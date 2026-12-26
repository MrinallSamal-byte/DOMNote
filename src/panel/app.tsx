import { BriefView } from './brief';
import { NoteView } from './note';
import { NotesView, PageBoxForm } from './notes';
import { ResultsView } from './results';
import { ReviewView } from './review';
import { ImportButton, SettingsView } from './settings';
import { choose, data, message, show, view } from './state';
import { StayOn } from './stay';

function FirstRun() {
  return (
    <>
      <h2>Point, write, hand over</h2>
      <ol>
        <li>Open your website and click the DOMNote icon. The page works as usual.</li>
        <li>
          Hold Alt+Shift (Option+Shift on a Mac) and click a part to write what should change.
        </li>
        <li>Make a brief here and paste it into your AI agent.</li>
      </ol>
      <p class="muted">Notes stay in this browser until you copy or save them.</p>
      <div class="row">
        <button
          type="button"
          class="primary"
          onClick={() => void chrome.tabs.create({ url: chrome.runtime.getURL('sample.html') })}
        >
          Try it on a sample page
        </button>
        <ImportButton />
      </div>
    </>
  );
}

function Screen() {
  const current = view.value;
  const { project } = data.value;
  if (current.name === 'settings') return <SettingsView key={project?.id} />;
  if (!project) return <FirstRun />;
  switch (current.name) {
    case 'note':
      return <NoteView key={current.id} id={current.id} />;
    case 'brief':
      return <BriefView key={project.id} />;
    case 'results':
      return (
        <ResultsView key={project.id} {...(current.briefId ? { briefId: current.briefId } : {})} />
      );
    case 'review':
      return (
        <ReviewView key={project.id} {...(current.briefId ? { briefId: current.briefId } : {})} />
      );
    default:
      return <NotesView key={project.id} />;
  }
}

export function App() {
  const { projects, project, notes, broken, tab } = data.value;
  return (
    <>
      <header class="top">
        <div class="row spread" style={{ marginTop: 0 }}>
          {projects.length > 1 ? (
            <select
              aria-label="Project"
              value={project?.id}
              onChange={(e) => choose(e.currentTarget.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          ) : (
            <h1>{project?.name ?? 'DOMNote'}</h1>
          )}
          {project && (
            <span class="muted">
              {notes.length} {notes.length === 1 ? 'note' : 'notes'}
            </span>
          )}
        </div>
        <nav class="row" aria-label="Sections">
          {(['notes', 'results', 'settings'] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-current={view.value.name === name ? 'page' : undefined}
              onClick={() => show({ name })}
            >
              {name[0]?.toUpperCase() + name.slice(1)}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {tab?.problem && (
          <p class="warn" role="alert">
            {tab.problem}
          </p>
        )}
        {broken > 0 && (
          <p class="warn" role="alert">
            {broken} {broken === 1 ? 'note' : 'notes'} could not be read and{' '}
            {broken === 1 ? 'is' : 'are'} not listed.
          </p>
        )}
        {message.value && (
          <p class="warn" role="status">
            {message.value}
          </p>
        )}
        {/* Outside the screens: it is needed before the first note, and on any of them. */}
        <StayOn />
        <PageBoxForm />
        <Screen />
      </main>
    </>
  );
}
