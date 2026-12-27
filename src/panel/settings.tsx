import { useState } from 'preact/hooks';
import { isLocalHost, originOf } from '../core/project';
import type { Project } from '../core/schema';
import { HOLD_KEYS, type HoldKeys, holdLabel, readSettings, type Settings } from '../core/settings';
import { label, remarkOf } from './common';
import { backupFile, download, importFile, slug } from './files';
import { ask, choose, data, getStore, message, reload, say, show } from './state';

const fail = (error: unknown) => {
  message.value = error instanceof Error ? error.message : 'That did not work.';
};

export function ImportButton() {
  const run = async (file: File | undefined) => {
    if (!file) return;
    message.value = '';
    try {
      const done = await importFile(getStore(), new Uint8Array(await file.arrayBuffer()));
      const parts = [
        `Added ${done.added} ${done.added === 1 ? 'note' : 'notes'} to “${done.projectName}”.`,
      ];
      if (done.skipped) parts.push(`${done.skipped} were already here.`);
      if (done.renumbered) parts.push(`${done.renumbered} got new numbers.`);
      if (done.noPicture) {
        parts.push(
          `${done.noPicture} ${done.noPicture === 1 ? 'picture is' : 'pictures are'} missing from the file.`,
        );
      }
      say(parts.join(' '));
      choose(done.projectId);
    } catch (error) {
      fail(error);
    }
  };
  return (
    <label class="btn soft">
      Import a project file
      <input
        type="file"
        accept=".zip"
        class="visually-hidden"
        onChange={(e) => void run(e.currentTarget.files?.[0])}
      />
    </label>
  );
}

/** How picking is switched on. The same for every project. */
function Keys() {
  const [settings, setSettings] = useState<Settings>();
  if (!settings) {
    void chrome.storage.local.get('settings').then((v) => setSettings(readSettings(v.settings)));
    return null;
  }
  const change = async (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await chrome.storage.local.set({ settings: next });
    // Open pages hear of it at once.
    await ask({ type: 'notes/changed' });
  };
  const mac = /Mac/.test(navigator.platform);
  return (
    <section class="group" aria-label="Picking">
      <h3>Picking</h3>
      <label class="row spread">
        <span>Hold</span>
        <select
          class="plain"
          value={settings.hold}
          onChange={(e) => void change({ hold: e.currentTarget.value as HoldKeys })}
        >
          {HOLD_KEYS.map((keys) => (
            <option key={keys} value={keys}>
              {holdLabel(keys, mac)}
            </option>
          ))}
        </select>
      </label>
      <label class="check">
        <input
          type="checkbox"
          checked={settings.keepPicking}
          onChange={(e) => void change({ keepPicking: e.currentTarget.checked })}
        />
        Pick without holding keys
      </label>
      <p class="small">
        {mac ? 'Option' : 'Alt'}+N opens DOMNote.{' '}
        <button
          type="button"
          class="link"
          onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}
        >
          Change it
        </button>
      </p>
      <button
        type="button"
        class="link start"
        onClick={() => {
          void change({ guide: 'again' });
          say(
            data.value.tab?.running
              ? 'The guide starts on the page'
              : 'The guide starts on the next page you use DOMNote on',
          );
        }}
      >
        Show the guide again
      </button>
    </section>
  );
}

function Masks({ project }: { project: Project }) {
  const [text, setText] = useState(project.extraMasks.join('\n'));
  const save = async () => {
    const extraMasks = text
      .split('\n')
      .map((l) => l.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 100);
    const bad = extraMasks.find((selector) => {
      try {
        document.createDocumentFragment().querySelector(selector);
        return false;
      } catch {
        return true;
      }
    });
    if (bad) {
      message.value = `“${bad}” is not a CSS pattern DOMNote understands.`;
      return;
    }
    await getStore().updateProject(project.id, (p) => ({ ...p, extraMasks }));
    say('Hidden parts saved');
  };
  return (
    <section class="group" aria-label="Hidden parts">
      <h3>Hidden parts</h3>
      <p class="small">
        Password, payment and one-time-code fields are always covered. To hide something else, add
        its CSS pattern, one to a line, such as .customer-name.
      </p>
      <textarea
        aria-label="Extra parts to hide"
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      {text !== project.extraMasks.join('\n') && (
        <button type="button" class="btn soft start" onClick={() => void save()}>
          Save hidden parts
        </button>
      )}
    </section>
  );
}

function Addresses({ project }: { project: Project }) {
  const [address, setAddress] = useState('');
  const { tab, projects } = data.value;
  const [alwaysOn, setAlwaysOn] = useState<boolean>();
  const tabOrigin = tab?.origin ?? '';
  const here = project.origins.includes(tabOrigin) && /^https?:/.test(tabOrigin);
  if (here && alwaysOn === undefined) {
    void chrome.storage.local.get('alwaysOn').then((v) => {
      setAlwaysOn(Array.isArray(v.alwaysOn) && v.alwaysOn.includes(tabOrigin));
    });
  }

  const add = async () => {
    const origin = originOf(address.trim());
    if (!origin || origin === 'null') {
      message.value = 'Type a full address, such as https://shop.example.';
      return;
    }
    const owner = projects.find((p) => p.id !== project.id && p.origins.includes(origin));
    if (owner) {
      message.value = `That address belongs to “${owner.name}”. Open that project to move its notes here.`;
      return;
    }
    await getStore().updateProject(project.id, (p) => ({
      ...p,
      origins: [...new Set([...p.origins, origin])],
    }));
    setAddress('');
  };
  const remove = (origin: string) =>
    getStore().updateProject(project.id, (p) => ({
      ...p,
      origins: p.origins.filter((o) => o !== origin),
      devOrigins: p.devOrigins.filter((o) => o !== origin),
    }));
  const dev = (origin: string, on: boolean) =>
    getStore().updateProject(project.id, (p) => ({
      ...p,
      devOrigins: on
        ? [...new Set([...p.devOrigins, origin])]
        : p.devOrigins.filter((o) => o !== origin),
    }));

  const keepOn = async (on: boolean) => {
    if (!tab) return;
    // Asking for the address must happen straight from the click.
    if (on && !(await chrome.permissions.request({ origins: [`${tabOrigin}/*`] }))) return;
    const reply = await ask({ type: 'site/always-on', tabId: tab.id, origin: tabOrigin, on });
    if (reply.ok) setAlwaysOn(on);
    else message.value = reply.error ?? 'That did not work.';
  };

  const local = (origin: string) => {
    try {
      return isLocalHost(new URL(origin).hostname);
    } catch {
      return false;
    }
  };

  return (
    <section class="group" aria-label="Addresses">
      <h3>Addresses in this project</h3>
      <p class="small">
        Notes show on the same page at each of these, such as your own computer and the live site.
      </p>
      <ul class="plain">
        {project.origins.map((origin) => (
          <li key={origin}>
            <div class="row spread">
              <span class="what">{origin.replace(/^chrome-extension:.*/, 'The sample page')}</span>
              {project.origins.length > 1 && (
                <button
                  type="button"
                  class="btn quiet"
                  aria-label={`Remove ${origin}`}
                  onClick={() => void remove(origin)}
                >
                  Remove
                </button>
              )}
            </div>
            {!local(origin) && /^https?:/.test(origin) && (
              <label class="check">
                <input
                  type="checkbox"
                  checked={project.devOrigins.includes(origin)}
                  onChange={(e) => void dev(origin, e.currentTarget.checked)}
                />
                Development site: look up lines of code
              </label>
            )}
          </li>
        ))}
      </ul>
      <div class="row">
        <input
          type="url"
          class="grow"
          aria-label="Another address for this project"
          placeholder="https://shop.example"
          value={address}
          onInput={(e) => setAddress(e.currentTarget.value)}
        />
        <button
          type="button"
          class="btn soft"
          disabled={!address.trim()}
          onClick={() => void add()}
        >
          Add
        </button>
      </div>
      {here && (
        <label class="check">
          <input
            type="checkbox"
            checked={!!alwaysOn}
            onChange={(e) => void keepOn(e.currentTarget.checked)}
          />
          <span class="what">Always on for {tabOrigin}</span>
        </label>
      )}
    </section>
  );
}

/** Joins two projects that turned out to be one site. */
function MoveNotes({ project }: { project: Project }) {
  const { projects } = data.value;
  const [into, setInto] = useState('');
  const move = async () => {
    const target = projects.find((p) => p.id === into);
    if (!target) return;
    try {
      const count = await getStore().mergeProjects(project.id, target.id);
      choose(target.id);
      message.value = `Moved ${count} notes into “${target.name}”. They have new numbers.`;
    } catch (error) {
      fail(error);
    }
  };

  if (projects.length < 2) return null;
  return (
    <section class="group" aria-label="Move notes">
      <h3>Move these notes</h3>
      <div class="row">
        <select
          class="grow"
          aria-label="Move these notes into"
          value={into}
          onChange={(e) => setInto(e.currentTarget.value)}
        >
          <option value="">Move these notes into…</option>
          {projects
            .filter((p) => p.id !== project.id)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
        <button type="button" class="btn soft" disabled={!into} onClick={() => void move()}>
          Move
        </button>
      </div>
    </section>
  );
}

/** Notes that can still be brought back. */
function Deleted() {
  const list = data.value.deleted.filter((n) => !n.erased);
  if (!list.length) return null;
  const erase = async () => {
    for (const note of list) await getStore().eraseNote(note.id);
    say(`Erased ${list.length} ${list.length === 1 ? 'note' : 'notes'}`);
  };
  return (
    <section class="group" aria-label="Deleted notes">
      <h3>Deleted notes</h3>
      <p class="small">They are erased a week after you delete them.</p>
      <ul class="plain">
        {list.map((note) => (
          <li key={note.id} class="row" style={{ flexWrap: 'nowrap' }}>
            <span class="grow one">{remarkOf(note)}</span>
            <button
              type="button"
              class="btn quiet"
              aria-label={`Bring back ${label(note)}`}
              onClick={() =>
                void getStore()
                  .restoreNote(note.id)
                  .then(() => say(`${label(note)} is back`))
              }
            >
              Bring back
            </button>
          </li>
        ))}
      </ul>
      <button type="button" class="btn danger start" onClick={() => void erase()}>
        Erase them now
      </button>
    </section>
  );
}

/** What is kept and what leaves, in the place where people look for it. */
const About = () => (
  <p class="small about">
    DOMNote {chrome.runtime.getManifest().version}. No server, no account, no analytics. Notes leave
    this browser only when you copy or save them.
  </p>
);

export function SettingsView() {
  const { project, notes } = data.value;
  const [name, setName] = useState(project?.name ?? '');
  const [confirming, setConfirming] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  if (!project) {
    return (
      <>
        <h2>Settings</h2>
        <Keys />
        <section class="group" aria-label="Backup">
          <h3>Backup</h3>
          <ImportButton />
        </section>
        <About />
      </>
    );
  }
  const rename = () =>
    name.trim() &&
    getStore().updateProject(project.id, (p) => ({ ...p, name: name.trim().slice(0, 80) }));
  const backup = async () => {
    try {
      download(
        await backupFile(getStore(), project.id),
        `domnote-${slug(project.name)}-backup.zip`,
        'application/zip',
      );
    } catch (error) {
      fail(error);
    }
  };
  const remove = async () => {
    await getStore().deleteProject(project.id);
    show({ name: 'notes' });
    await reload();
  };
  const tidy = name.trim();

  return (
    <>
      <h2>Settings</h2>
      <Keys />
      <section class="group" aria-label="Backup">
        <h3>Backup</h3>
        <p class="small">Notes live only in this browser. Removing DOMNote deletes them.</p>
        <div class="row">
          <button type="button" class="btn soft" onClick={() => void backup()}>
            Back up this project
          </button>
          <ImportButton />
        </div>
      </section>
      <Deleted />
      <details class="more" open={advanced} onToggle={(e) => setAdvanced(e.currentTarget.open)}>
        <summary>This project</summary>
        <section class="group" aria-label="Project">
          <h3>Name</h3>
          <div class="row">
            <input
              type="text"
              class="grow"
              aria-label="Project name"
              value={name}
              maxLength={80}
              onInput={(e) => setName(e.currentTarget.value)}
            />
            {tidy && tidy !== project.name && (
              <button type="button" class="btn soft" onClick={() => void rename()}>
                Rename
              </button>
            )}
          </div>
        </section>
        <Addresses project={project} />
        <Masks project={project} />
        <MoveNotes project={project} />
        <section class="group" aria-label="Delete project">
          {confirming ? (
            <>
              <p class="say">
                This erases {notes.length === 1 ? 'the note' : `all ${notes.length} notes`} and
                every brief of “{project.name}”. It cannot be undone.
              </p>
              <div class="row">
                <button type="button" class="btn soft danger" onClick={() => void remove()}>
                  Yes, delete {notes.length} {notes.length === 1 ? 'note' : 'notes'}
                </button>
                <button type="button" class="btn quiet" onClick={() => setConfirming(false)}>
                  Keep them
                </button>
              </div>
            </>
          ) : (
            <button type="button" class="btn danger start" onClick={() => setConfirming(true)}>
              Delete project
            </button>
          )}
        </section>
      </details>
      <About />
    </>
  );
}
