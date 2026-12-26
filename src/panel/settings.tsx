import { useState } from 'preact/hooks';
import { isLocalHost, originOf } from '../core/project';
import type { Project } from '../core/schema';
import { HOLD_KEYS, type HoldKeys, holdLabel, readSettings, type Settings } from '../core/settings';
import { Back } from './common';
import { backupFile, download, importFile, slug } from './files';
import { ask, choose, data, getStore, message, show } from './state';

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
      <label class="button">
        Import a project file
        <input
          type="file"
          accept=".zip"
          class="visually-hidden"
          onChange={(e) => void run(e.currentTarget.files?.[0])}
        />
      </label>
      {result && <p role="status">{result}</p>}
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
    <>
      <h3>Picking</h3>
      <label class="check">
        <span>Hold to pick</span>
        <select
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
        <span>Keep picking on without holding keys (Done stops it)</span>
      </label>
      <p class="muted">
        If these keys switch your keyboard language, choose others. {mac ? 'Option' : 'Alt'}+N opens
        DOMNote; change that at chrome://extensions/shortcuts.
      </p>
    </>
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
    message.value = 'Saved.';
  };
  return (
    <>
      <h3>Hidden parts</h3>
      <p class="muted">
        Password, payment and one-time-code fields are always covered. To hide something else, add
        its CSS pattern on a line of its own, such as .customer-name.
      </p>
      <textarea
        aria-label="Extra parts to hide"
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      <div class="row">
        <button type="button" onClick={() => void save()}>
          Save hidden parts
        </button>
      </div>
    </>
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
    <>
      <h3>Addresses in this project</h3>
      <ul class="plain">
        {project.origins.map((origin) => (
          <li key={origin} class="card">
            <div class="row spread">
              <span class="what">{origin}</span>
              {project.origins.length > 1 && (
                <button
                  type="button"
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
          aria-label="Another address for this project"
          placeholder="https://shop.example"
          value={address}
          onInput={(e) => setAddress(e.currentTarget.value)}
        />
        <button type="button" disabled={!address.trim()} onClick={() => void add()}>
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
          <button type="button" disabled={!into} onClick={() => void move()}>
            Move
          </button>
        </div>
      )}
    </>
  );
}

export function SettingsView() {
  const { project, notes } = data.value;
  const [name, setName] = useState(project?.name ?? '');
  const [confirming, setConfirming] = useState(false);
  if (!project) {
    return (
      <>
        <Back />
        <h2>Settings</h2>
        <ImportButton />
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
  };

  return (
    <div key={project.id}>
      <Back />
      <h2>Settings</h2>
      <h3>Project name</h3>
      <div class="row">
        <input
          type="text"
          class="grow"
          aria-label="Project name"
          value={name}
          maxLength={80}
          onInput={(e) => setName(e.currentTarget.value)}
        />
        <button type="button" onClick={() => void rename()}>
          Rename
        </button>
      </div>
      <Keys />
      <Addresses project={project} />
      <Masks project={project} />
      <h3>Backup</h3>
      <p class="muted">
        Notes live only in this browser. Removing DOMNote deletes them, so keep a backup of anything
        that matters.
      </p>
      <div class="row">
        <button type="button" onClick={() => void backup()}>
          Back up this project
        </button>
        <ImportButton />
      </div>
      <h3>Delete</h3>
      {confirming ? (
        <div class="row">
          <button type="button" class="danger" onClick={() => void remove()}>
            Yes, delete {notes.length} {notes.length === 1 ? 'note' : 'notes'}
          </button>
          <button type="button" onClick={() => setConfirming(false)}>
            Keep them
          </button>
        </div>
      ) : (
        <button type="button" class="danger" onClick={() => setConfirming(true)}>
          Delete project
        </button>
      )}
    </div>
  );
}
