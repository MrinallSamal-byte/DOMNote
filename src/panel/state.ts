// What the side panel knows, and how it keeps itself up to date.

import { signal } from '@preact/signals';
import {
  type OkReply,
  okReplySchema,
  type PageBox,
  type PanelMessage,
  tabStateSchema,
} from '../core/messages';
import { originOf } from '../core/project';
import type { Brief, Note, Project } from '../core/schema';
import { openStore, type Store } from '../store/db';

export type View =
  | { name: 'notes' }
  | { name: 'note'; id: string }
  | { name: 'brief'; followUp?: boolean }
  | { name: 'results'; briefId?: string }
  | { name: 'review'; briefId?: string }
  | { name: 'settings' };

export type Tab = {
  id: number;
  origin: string;
  problem: string;
  box: NonNullable<PageBox> | null;
  picking: boolean;
};

export type Data = {
  projects: Project[];
  project: Project | undefined;
  notes: Note[];
  /** Kept so that a brief that held them still counts them. */
  deleted: Note[];
  broken: number;
  briefs: Brief[];
  tab: Tab | undefined;
  loaded: boolean;
};

const CHANNEL = 'domnote';

export const data = signal<Data>({
  projects: [],
  project: undefined,
  notes: [],
  deleted: [],
  broken: 0,
  briefs: [],
  tab: undefined,
  loaded: false,
});
export const view = signal<View>({ name: 'notes' });
export const message = signal<string>('');
/** Set when the user picks a project by hand, until they move to another tab. */
let chosen: string | undefined;
let store: Store;

export const getStore = () => store;

export function show(next: View): void {
  message.value = '';
  view.value = next;
  window.scrollTo(0, 0);
}

export async function ask(request: PanelMessage): Promise<OkReply> {
  try {
    const reply = okReplySchema.safeParse(await chrome.runtime.sendMessage(request));
    return reply.success ? reply.data : { ok: false, error: 'No answer from DOMNote.' };
  } catch {
    return { ok: false, error: 'DOMNote did not answer. Close and open this panel.' };
  }
}

/** Sends a request and shows what went wrong, if anything. */
export async function act(request: PanelMessage): Promise<boolean> {
  const reply = await ask(request);
  message.value = reply.ok ? '' : (reply.error ?? 'That did not work.');
  return reply.ok;
}

async function activeTab(): Promise<Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return undefined;
  const keys = [`tab:${tab.id}`, `problem:${tab.id}`];
  const stored = await chrome.storage.session.get(keys);
  const parsed = tabStateSchema.safeParse(stored[`tab:${tab.id}`]);
  const state = parsed.success ? parsed.data : undefined;
  const problem = stored[`problem:${tab.id}`];
  return {
    id: tab.id,
    origin: originOf(state?.url ?? tab.url ?? ''),
    problem: typeof problem === 'string' ? problem : '',
    box: state?.box ?? null,
    picking: state?.picking ?? false,
  };
}

let reloading: Promise<void> = Promise.resolve();

export function reload(): Promise<void> {
  reloading = reloading.then(load).catch((error: unknown) => {
    message.value = error instanceof Error ? error.message : 'The notes could not be read.';
  });
  return reloading;
}

async function load(): Promise<void> {
  const [projects, tab] = await Promise.all([store.listProjects(), activeTab()]);
  const forTab = tab && projects.find((p) => p.origins.includes(tab.origin));
  const project =
    projects.find((p) => p.id === chosen) ??
    forTab ??
    projects.find((p) => p.id === data.value.project?.id) ??
    projects[0];
  const list = project ? await store.listNotes(project.id, true) : { notes: [], broken: 0 };
  const briefs = project ? await store.listBriefs(project.id) : [];
  data.value = {
    projects,
    project,
    notes: list.notes.filter((n) => !n.deletedAt),
    deleted: list.notes.filter((n) => n.deletedAt),
    broken: list.broken,
    briefs,
    tab,
    loaded: true,
  };
}

export function choose(projectId: string): void {
  chosen = projectId;
  show({ name: 'notes' });
  void reload();
}

export async function start(): Promise<void> {
  const channel = new BroadcastChannel(CHANNEL);
  store = await openStore({
    onChange: (projectId) => {
      channel.postMessage({ type: 'notes/changed', projectId });
      void ask({ type: 'notes/changed' });
      void reload();
    },
  });
  channel.onmessage = () => void reload();
  chrome.tabs.onActivated.addListener(() => {
    chosen = undefined;
    void reload();
  });
  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area === 'session') void reload();
  });
  await reload();
}
