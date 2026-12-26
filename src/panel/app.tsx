import { isForNextBrief } from '../core/status';
import { Icon } from '../ui/icons';
import { Logo } from '../ui/logo';
import { BriefView } from './brief';
import { NoteView } from './note';
import { NotesView, PageBoxForm } from './notes';
import { ResultsView } from './results';
import { ReviewView, TO_REVIEW } from './review';
import { SettingsView } from './settings';
import { FirstRun } from './start';
import { choose, data, message, say, show, toast, type View, view } from './state';
import { ThisPage } from './stay';

function Screen() {
  const current = view.value;
  const { project } = data.value;
  if (current.name === 'settings') return <SettingsView key={project?.id} />;
  if (!project) return <FirstRun />;
  switch (current.name) {
    case 'note':
      return <NoteView key={current.id} id={current.id} />;
    case 'brief':
      return (
        <BriefView
          key={`${project.id}${current.only ?? ''}`}
          {...(current.only ? { only: current.only } : {})}
        />
      );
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

/** The three steps of the work, left to right. */
const TABS: { view: 'notes' | 'brief' | 'results'; text: string; at: View['name'][] }[] = [
  { view: 'notes', text: 'Notes', at: ['notes', 'note'] },
  { view: 'brief', text: 'Brief', at: ['brief'] },
  { view: 'results', text: 'Check', at: ['results', 'review'] },
];

function Toast() {
  const now = toast.value;
  if (!now) return null;
  const { undo } = now;
  return (
    <div class="toast" role="status">
      <span>{now.text}</span>
      {undo && (
        <button
          type="button"
          class="btn"
          onClick={() => {
            toast.value = null;
            void undo().catch(() => say('That could not be undone.'));
          }}
        >
          <Icon name="undo" />
          Undo
        </button>
      )}
    </div>
  );
}

export function App() {
  const { projects, project, notes, broken, loaded } = data.value;
  const current = view.value.name;
  if (!loaded && !message.value) return null;
  const counts = {
    notes: notes.length,
    brief: notes.filter(isForNextBrief).length,
    results: notes.filter((n) => TO_REVIEW.includes(n.status) || n.status === 'missed').length,
  };
  return (
    <>
      <header class="top">
        <div class="bar">
          <Logo size={22} />
          <div class="name">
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
          </div>
          <button
            type="button"
            class="btn quiet square"
            aria-label="Settings"
            title="Settings"
            aria-pressed={current === 'settings'}
            onClick={() => show({ name: current === 'settings' ? 'notes' : 'settings' })}
          >
            <Icon name="settings" />
          </button>
        </div>
        {project && (
          <nav class="tabs" aria-label="Steps">
            {TABS.map((tab) => (
              <button
                key={tab.view}
                type="button"
                aria-current={tab.at.includes(current) ? 'page' : undefined}
                onClick={() => show({ name: tab.view })}
              >
                {tab.text}
                {counts[tab.view] > 0 && (
                  <span class={`count ${tab.view === 'results' ? 'hot' : ''}`}>
                    {counts[tab.view]}
                  </span>
                )}
              </button>
            ))}
          </nav>
        )}
      </header>
      <main>
        {broken > 0 && (
          <p class="say bad" role="alert">
            {broken} {broken === 1 ? 'note' : 'notes'} could not be read and{' '}
            {broken === 1 ? 'is' : 'are'} not listed.
          </p>
        )}
        {message.value && (
          <p class="say" role="alert">
            {message.value}
          </p>
        )}
        {/* Outside the screens: a note being written on the page can be finished from any. */}
        <PageBoxForm />
        {['notes', 'note'].includes(current) && <ThisPage />}
        <Screen />
      </main>
      <Toast />
    </>
  );
}
