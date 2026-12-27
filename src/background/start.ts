// The Chrome wiring: the icon, injection, tabs and messages. The behaviour is in handlers.ts.

import {
  contentMessageSchema,
  type OkReply,
  type OverlayMessage,
  okReplySchema,
  type PanelMessage,
  panelMessageSchema,
  type TabState,
  tabStateSchema,
} from '../core/messages';
import { originOf, routeKey } from '../core/project';
import { readSettings } from '../core/settings';
import { openStore, type Store } from '../store/db';
import { composeShot } from './compose';
import { CANNOT, createHandlers, type Handlers, type Platform, startProblem } from './handlers';

export const CHANNEL = 'domnote';
const tabKey = (tabId: number) => `tab:${tabId}`;

const isOwnPage = (url: string | undefined) => !!url?.startsWith(chrome.runtime.getURL(''));

const platform: Platform = {
  async capture(tabId) {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.active) throw new Error('The tab was not in front.');
    const shoot = () => chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    const dataUrl = await shoot().catch(async (error: unknown) => {
      // The worker may have restarted and forgotten when it last took one.
      if (!/MAX_CAPTURE|per second|quota/i.test(String(error))) throw error;
      await platform.wait(1100);
      return shoot();
    });
    // Chrome pictures whatever is in front. If that changed meanwhile, it is another page.
    if (!(await chrome.tabs.get(tabId)).active) throw new Error('The tab was not in front.');
    return (await fetch(dataUrl)).blob();
  },
  compose: composeShot,
  async send(tabId, message) {
    // The extension's own sample page is not reached through `tabs.sendMessage`.
    if (isOwnPage((await platform.getTab(tabId))?.url)) {
      return chrome.runtime.sendMessage({ forTab: tabId, message });
    }
    return chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
  },
  local: {
    get: async (key) => (await chrome.storage.local.get(key))[key],
    set: (key, value) => chrome.storage.local.set({ [key]: value }),
    remove: (key) => chrome.storage.local.remove(key),
  },
  setTab: (tabId, state) =>
    state
      ? chrome.storage.session.set({ [tabKey(tabId)]: state })
      : chrome.storage.session.remove(tabKey(tabId)),
  getTab: async (tabId) =>
    readState((await chrome.storage.session.get(tabKey(tabId)))[tabKey(tabId)]),
  async openPanel(tabId, noteId) {
    // Before anything is awaited: Chrome wants the click that led here.
    const opening = chrome.sidePanel.open({ tabId }).catch(() => undefined);
    await chrome.storage.session.set({ go: { noteId: noteId ?? '', at: Date.now() } });
    await opening;
  },
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
};

function readState(value: unknown): TabState | undefined {
  const parsed = tabStateSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

async function tabStates(): Promise<[number, TabState][]> {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all).flatMap(([key, value]) => {
    const state = key.startsWith('tab:') ? readState(value) : undefined;
    return state ? [[Number(key.slice(4)), state] as [number, TabState]] : [];
  });
}

/** Puts the page script and the overlay into a tab and starts it. */
async function start(tabId: number, picking: boolean): Promise<OkReply> {
  try {
    if (isOwnPage((await platform.getTab(tabId))?.url)) {
      await platform.send(tabId, { type: 'overlay/start', picking });
      return { ok: true };
    }
    // The frames are not waited for: Chrome answers only when the last of them has loaded, and
    // an advert may never do so.
    void chrome.scripting
      .executeScript({
        target: { tabId, allFrames: true },
        world: 'MAIN',
        files: ['page-probe.js'],
      })
      .catch(() => undefined);
    // Straight away, for the same reason: whoever presses the icon sees the page already.
    const page = { target: { tabId }, injectImmediately: true };
    await chrome.scripting.executeScript({ ...page, world: 'MAIN', files: ['page-probe.js'] });
    await chrome.scripting.executeScript({ ...page, files: ['overlay.js'] });
    await platform.send(tabId, { type: 'overlay/start', picking });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: startProblem(error) };
  }
}

/** Sends to the overlay, putting it there first when it is not. */
async function tell(tabId: number, message: OverlayMessage): Promise<OkReply> {
  try {
    const reply = okReplySchema.safeParse(await platform.send(tabId, message));
    if (reply.success) return reply.data;
  } catch {
    // Not there yet.
  }
  const started = await start(tabId, false);
  if (!started.ok) return started;
  return okReplySchema.parse(await platform.send(tabId, message));
}

const settings = async () => readSettings((await chrome.storage.local.get('settings')).settings);

/** Starts the way the user likes it: with the page working normally, unless they chose not. */
const startAsChosen = async (tabId: number) => start(tabId, (await settings()).keepPicking);

const alwaysOn = async (): Promise<string[]> => {
  const value = (await chrome.storage.local.get('alwaysOn')).alwaysOn;
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
};

function loaded(tabId: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      chrome.tabs.onUpdated.removeListener(listen);
      clearTimeout(timer);
      resolve();
    };
    const listen = (id: number, change: { status?: string }) => {
      if (id === tabId && change.status === 'complete') done();
    };
    // A page with a part that never loads is used as it is by then.
    const timer = setTimeout(done, 6000);
    chrome.tabs.onUpdated.addListener(listen);
  });
}

/** Opens or reuses a tab showing the note's page, then scrolls to its pin. */
async function goto(store: Store, noteId: string, takeNow: boolean): Promise<OkReply> {
  const note = await store.getNote(noteId);
  const project = note && (await store.getProject(note.projectId));
  if (!note || !project) return { ok: false, error: 'That note is gone.' };
  let tabId: number | undefined;
  for (const [id, state] of await tabStates()) {
    const same =
      project.origins.includes(originOf(state.url)) && routeKey(state.url) === note.page.routeKey;
    if (same && (await chrome.tabs.get(id).catch(() => undefined))) {
      tabId = id;
      break;
    }
  }
  if (tabId === undefined) {
    // A note keeps only the end of a file's path, so DOMNote cannot open it by itself.
    if (note.page.url.startsWith('file:')) {
      return {
        ok: false,
        error: 'Open that file in a tab, click the DOMNote icon, then try again.',
      };
    }
    if (!/^https?:/.test(note.page.url)) return { ok: false, error: CANNOT };
    const tab = await chrome.tabs.create({ url: note.page.url });
    if (tab.id === undefined) return { ok: false, error: 'The page could not be opened.' };
    tabId = tab.id;
    await loaded(tabId);
  } else {
    const tab = await chrome.tabs.update(tabId, { active: true });
    if (tab) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
  }
  return tell(tabId, { type: 'overlay/flash', noteId, takeNow });
}

export function startBackground(): void {
  const channel = new BroadcastChannel(CHANNEL);
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;

  const refreshPages = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      for (const [tabId] of await tabStates()) {
        await platform.send(tabId, { type: 'overlay/refresh' }).catch(() => undefined);
      }
    }, 200);
  };

  let opened: Promise<{ store: Store; handlers: Handlers }> | undefined;
  const open = () => {
    opened ??= openStore({
      onChange: (projectId) => {
        channel.postMessage({ type: 'notes/changed', projectId });
        refreshPages();
      },
    }).then(async (store) => {
      const day = 86_400_000;
      // Tidying up that fails must not keep anyone from their notes.
      await Promise.allSettled([
        store.dropOldPending(new Date(Date.now() - day).toISOString()),
        store.eraseDeleted(new Date(Date.now() - 7 * day).toISOString()),
      ]);
      return { store, handlers: createHandlers(store, platform) };
    });
    // A database that would not open is tried again with the next message.
    opened.catch(() => {
      opened = undefined;
    });
    return opened;
  };

  chrome.action.onClicked.addListener((tab) => {
    if (tab.id === undefined) return;
    // This must run before anything is awaited: it needs the click.
    void chrome.sidePanel.open({ tabId: tab.id }).catch(() => undefined);
    const tabId = tab.id;
    void startAsChosen(tabId).then(async (reply) => {
      await chrome.storage.session.set({
        [`problem:${tabId}`]: reply.ok ? '' : (reply.error ?? ''),
      });
    });
  });

  /**
   * Sites to start on by themselves: those set to "Always on", and those with notes that
   * Chrome already lets DOMNote read. Holding the keys then works on every page of them.
   */
  async function wanted(origin: string): Promise<boolean> {
    if ((await alwaysOn()).includes(origin)) return true;
    const { store } = await open();
    if (!(await store.findProjectByOrigin(origin))) return false;
    return chrome.permissions.contains({ origins: [`${origin}/*`] }).catch(() => false);
  }

  async function panel(message: PanelMessage): Promise<OkReply> {
    const { store } = await open();
    switch (message.type) {
      case 'page/goto':
        return goto(store, message.noteId, message.takeNow);
      case 'page/pick':
        return start(message.tabId, true);
      case 'page/start':
        return startAsChosen(message.tabId);
      case 'page/repin':
        return tell(message.tabId, { type: 'overlay/repin', noteId: message.noteId });
      case 'page/note-box':
        return tell(message.tabId, {
          type: 'overlay/save-box',
          kind: message.kind,
          remark: message.remark,
          appliesTo: message.appliesTo,
        });
      case 'notes/changed':
        refreshPages();
        return { ok: true };
      case 'site/always-on': {
        const rest = (await alwaysOn()).filter((o) => o !== message.origin);
        await chrome.storage.local.set({ alwaysOn: message.on ? [...rest, message.origin] : rest });
        return message.on ? startAsChosen(message.tabId) : { ok: true };
      }
    }
  }

  // Someone who has just installed it gets a page to try it on, with the guide over it. An
  // update opens nothing, and nor does coming back to notes made before.
  chrome.runtime.onInstalled.addListener(({ reason }) => {
    if (reason !== 'install') return;
    void open().then(async ({ store }) => {
      if ((await store.listProjects()).length) return;
      await chrome.tabs.create({ url: chrome.runtime.getURL('sample.html') });
    });
  });

  chrome.runtime.onMessage.addListener((raw, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return false;
    const fail = (error: unknown) =>
      respond({
        ok: false,
        error: error instanceof Error ? error.message : 'Something went wrong.',
      });

    // The sample page is one of ours, but speaks as a page in a tab does.
    const fromSample = sender.url?.startsWith(chrome.runtime.getURL('sample.html'));
    if (isOwnPage(sender.url) && !fromSample) {
      if (__DOMNOTE_TEST__ && raw?.type === 'test/start' && typeof raw.url === 'string') {
        void chrome.tabs
          .query({})
          .then((tabs) => tabs.find((t) => t.url === raw.url)?.id)
          .then((id) =>
            id === undefined ? { ok: false, error: 'no tab' } : start(id, raw.picking !== false),
          )
          .then(respond, fail);
        return true;
      }
      const message = panelMessageSchema.safeParse(raw);
      if (!message.success) return false;
      void panel(message.data).then(respond, fail);
      return true;
    }

    // Anything else must come from a page in a tab.
    const tabId = sender.tab?.id;
    const url = sender.url;
    if (tabId === undefined || !url || (sender.frameId ?? 0) !== 0) return false;
    const message = contentMessageSchema.safeParse(raw);
    if (!message.success) {
      respond({ ok: false, error: 'DOMNote could not read that.' });
      return false;
    }
    if (message.data.type === 'panel/open') {
      // Straight away: Chrome opens the panel only while it still sees the click.
      void platform.openPanel(tabId, message.data.noteId).then(() => respond({ ok: true }), fail);
      return true;
    }
    void open()
      .then(({ handlers }) => handlers.content(message.data, { tabId, url }))
      .then(respond, fail);
    return true;
  });

  // A new page in a tab DOMNote was on, or on a site that is always on.
  const slow = new Map<number, symbol>();
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (!change.status) return;
    const turn = Symbol();
    slow.set(tabId, turn);
    void (async () => {
      if (change.status === 'loading') {
        // A page can wait for ever for one picture or advert. After a while it is used anyway.
        for (let i = 0; i < 6; i++) {
          await platform.wait(1500);
          if (slow.get(tabId) !== turn) return;
          if (!(await chrome.tabs.get(tabId)).pendingUrl) break;
        }
      }
      const state = await platform.getTab(tabId);
      // The sample page starts its own overlay.
      if (isOwnPage(state?.url)) return;
      const url = (await chrome.tabs.get(tabId)).url;
      // The address is only there for sites DOMNote may read.
      const origin = url ? originOf(url) : '';
      if (state) {
        // Going to another site ends it there: picking must not start on a stranger.
        const same = !url || origin === originOf(state.url);
        // Closed by the user: it stays closed on this site.
        if (same && state.hidden) return;
        const reply = same ? await start(tabId, state.picking) : { ok: false };
        if (!reply.ok) await platform.setTab(tabId, null);
        if (same) return;
      }
      if (url && /^https?:/.test(url) && (await wanted(origin))) await startAsChosen(tabId);
    })().catch(() => undefined);
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    slow.delete(tabId);
    void chrome.storage.session.remove([tabKey(tabId), `problem:${tabId}`]);
  });
}
