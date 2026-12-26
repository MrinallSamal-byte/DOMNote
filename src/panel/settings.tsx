import { useState } from 'preact/hooks';
import { isLocalHost, originOf } from '../core/project';
import type { Project } from '../core/schema';
import { HOLD_KEYS, type HoldKeys, holdLabel, readSettings, type Settings } from '../core/settings';
import { Icon } from '../ui/icons';
import { label, remarkOf, Tab } from './common';
import { backupFile, download, importFile, slug } from './files';
import { ask, choose, data, getStore, message, reload, say, show } from './state';

const fail = (error: unknown) => {
  message.value = error instanceof Error ? error.message : 'That did not work.';
};

export function ImportButton() {
  const [result, setResult] = useState('');
  const run = async (file: File | undefined) => {
    if (!file) return;
    setResult('');
    message.value = '';
    try {
      const done = await importFile(getStore(), new Uint8Array(await file.arrayBuffer()));
      const parts = [
        `Added ${done.added} ${done.added === 1 ? 'note' : 'notes'} to “${done.projectName}”.`,
      ];
      if (done.skipped) parts.push(`${done.skipped} were already here.`);
      if (done.renumbered) parts.push(`${done.renumbered} got new numbers.`);
      setResult(parts.join(' '));
      choose(done.projectId);
    } catch (error) {
      fail(error);
    }
  };
  return (
    <>
      <label class="btn">
        <Icon name="undo" />
        Import a project file
        <input
          type="file"
          accept=".zip"
          class="visually-hidden"
          onChange={(e) => void run(e.currentTarget.files?.[0])}
        />
      </label>
      {result && (
        <p class="say good" role="status">
          {result}
        </p>
      )}
    </>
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
    <section class="block" aria-label="Picking">
      <h3>Picking</h3>
      <label class="row spread">
        <span>Hold to pick</span>
        <select
          style={{ width: 'auto' }}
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
      <p class="small">If these keys switch your keyboard's language, choose others.</p>
      <label class="check">
        <input
          type="checkbox"
          checked={settings.keepPicking}
          onChange={(e) => void change({ keepPicking: e.currentTarget.checked })}
        />
        <span>
          Pick without holding keys
          <span class="sub">Picking is then on from the start, until you press Done.</span>
        </span>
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
    <section class="block" aria-label="Hidden parts">
      <h3>Hidden parts</h3>
      <p class="small">
        Password, payment and one-time-code fields are always covered. To hide something else, add
        its CSS pattern on a line of its own, such as .customer-name.
      </p>
      <textarea
        aria-label="Extra parts to hide"
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      {text !== project.extraMasks.join('\n') && (
        <button type="button" class="btn" onClick={() => void save()}>
          Save hidden parts
        </button>
      )}
    </section>
  );
}

function Addresses({ project }: { project: Project }) {
  const [address, setAddress] = useState('');
  const { tab, projects } = data.value;
  const [into, setInto] = useState('');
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

  const local = (origin: string) => {
    try {
      return isLocalHost(new URL(origin).hostname);
    } catch {
      return false;
    }
  };

  return (
    <section class="block" aria-label="Addresses">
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
                <span>This is a development site. Look up source lines here.</span>
              </label>
            )}
          </li>
        ))}
      </ul>
      <div class="row">
        <input
          type="url"
          class="grow"
          style={{ width: 'auto' }}
          aria-label="Another address for this project"
          placeholder="https://shop.example"
          value={address}
          onInput={(e) => setAddress(e.currentTarget.value)}
        />
        <button type="button" class="btn" disabled={!address.trim()} onClick={() => void add()}>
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
          <span>Always on for {tabOrigin}</span>
        </label>
      )}
      {projects.length > 1 && (
        <div class="row">
          <select
            class="grow"
            style={{ width: 'auto' }}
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
          <button type="button" class="btn" disabled={!into} onClick={() => void move()}>
            Move
          </button>
        </div>
      )}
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
    <section class="block" aria-label="Deleted notes">
      <h3>Deleted notes</h3>
      <p class="small">They are erased a week after you delete them.</p>
      <ul class="plain">
        {list.map((note) => (
          <li key={note.id} class="row" style={{ flexWrap: 'nowrap' }}>
            <Tab note={note} />
            <span class="grow sub one">{remarkOf(note)}</span>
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
              <Icon name="undo" />
              Bring back
            </button>
          </li>
        ))}
      </ul>
      <button type="button" class="btn quiet danger" onClick={() => void erase()}>
        Erase them now
      </button>
    </section>
  );
}

/** What is kept and what leaves, in the place where people look for it. */
const About = () => (
  <section class="block" aria-label="About DOMNote">
    <h3>About DOMNote {chrome.runtime.getManifest().version}</h3>
    <p class="small">
      Everything stays in this browser. DOMNote has no server, no account and no analytics. Text
      leaves only when you copy or save a brief, and pictures only in a package or a backup. On your
      own development sites it reads that site's source maps to find the line of code.
    </p>
  </section>
);

export function SettingsView() {
  const { project, notes } = data.value;
  const [name, setName] = useState(project?.name ?? '');
  const [confirming, setConfirming] = useState(false);
  if (!project) {
    return (
      <>
        <h2>Settings</h2>
        <Keys />
        <section class="block" aria-label="Backup">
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
      <section class="block" aria-label="Project">
        <h3>Project name</h3>
        <div class="row">
          <input
            type="text"
            class="grow"
            style={{ width: 'auto' }}
            aria-label="Project name"
            value={name}
            maxLength={80}
            onInput={(e) => setName(e.currentTarget.value)}
          />
          <button
            type="button"
            class="btn"
            disabled={!tidy || tidy === project.name}
            onClick={() => void rename()}
          >
            Rename
          </button>
        </div>
      </section>
      <Addresses project={project} />
      <Masks project={project} />
      <Deleted />
      <section class="block" aria-label="Backup">
        <h3>Backup</h3>
        <p class="small">
          Notes live only in this browser, and removing DOMNote deletes them. A backup brings them
          back, also on another computer.
        </p>
        <div class="row even">
          <button type="button" class="btn" onClick={() => void backup()}>
            <Icon name="save" />
            Back up this project
          </button>
          <ImportButton />
        </div>
      </section>
      <section class="block" aria-label="Delete project">
        <h3>Delete project</h3>
        {confirming ? (
          <>
            <p class="say bad">
              This erases {notes.length === 1 ? 'the note' : `all ${notes.length} notes`} and every
              brief of “{project.name}”. It cannot be undone.
            </p>
            <div class="row even">
              <button type="button" class="btn danger" onClick={() => void remove()}>
                Yes, delete {notes.length} {notes.length === 1 ? 'note' : 'notes'}
              </button>
              <button type="button" class="btn" onClick={() => setConfirming(false)}>
                Keep them
              </button>
            </div>
          </>
        ) : (
          <button type="button" class="btn quiet danger" onClick={() => setConfirming(true)}>
            <Icon name="trash" />
            Delete project
          </button>
        )}
      </section>
      <About />
    </>
  );
}
