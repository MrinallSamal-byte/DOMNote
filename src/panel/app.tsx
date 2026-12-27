import { Icon } from '../ui/icons';
import { BriefView } from './brief';
import { NoteView } from './note';
import { NotesView, PageBoxForm } from './notes';
import { ResultsView, TO_REVIEW } from './results';
import { ReviewView } from './review';
import { SettingsView } from './settings';
import { FirstRun } from './start';
import { choose, data, message, say, show, toast, view } from './state';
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
          key={project.id}
          {...(current.pictures ? { pictures: true } : {})}
          {...(current.briefId ? { briefId: current.briefId } : {})}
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
          Undo
        </button>
      )}
    </div>
  );
}

export function App() {
  const { projects, project, notes, briefs, broken, loaded } = data.value;
  const current = view.value.name;
  if (!loaded && !message.value) return null;
  const checking = ['results', 'review'].includes(current);
  const toReview = notes.filter((n) => TO_REVIEW.includes(n.status)).length;
  const tab = (name: 'notes' | 'results', text: string, here: boolean, number = 0) => (
    <button type="button" aria-current={here ? 'page' : undefined} onClick={() => show({ name })}>
      {text}
      {number > 0 && <span>{number}</span>}
    </button>
  );
  return (
    <>
      <header class="top">
        {/* There is nothing to check before something has gone out. */}
        {project && briefs.length > 0 ? (
          <nav aria-label="Steps">
            {tab('notes', 'Notes', ['notes', 'note', 'brief'].includes(current))}
            {tab('results', 'Results', checking, toReview)}
          </nav>
        ) : (
          <h1>{project ? 'Notes' : 'DOMNote'}</h1>
        )}
        {projects.length > 1 && (
          <select
            class="plain"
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
        )}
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
      </header>
      <main>
        {broken > 0 && (
          <p class="say" role="alert">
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
