// What the background worker does with each message. Chrome is passed in, so tests can run
// these with a stand-in. The worker may stop at any moment: nothing here is only in memory.

import {
  type ContentMessage,
  type DraftReply,
  type HelloReply,
  type MeasureReply,
  measureReplySchema,
  type OkReply,
  type OverlayMessage,
  type TabState,
  typingSchema,
} from '../core/messages';
import { originOf, routeKey } from '../core/project';
import type { Note, Project } from '../core/schema';
import { planShot, sameRects } from '../core/shot';
import type { Store, StoredImage } from '../store/db';

export type Sender = { tabId: number; url: string };

export type Platform = {
  /** The visible part of the tab's window, as a PNG. Rejects when that is not allowed. */
  capture: (tabId: number) => Promise<Blob>;
  compose: (
    picture: Blob,
    planFor: (image: { width: number; height: number }) => ReturnType<typeof planShot>,
  ) => Promise<Omit<StoredImage, 'id' | 'noteId'>>;
  send: (tabId: number, message: OverlayMessage) => Promise<unknown>;
  local: {
    get: (key: string) => Promise<unknown>;
    set: (key: string, value: unknown) => Promise<void>;
    remove: (key: string) => Promise<void>;
  };
  /** Kept for the browser session only. */
  setTab: (tabId: number, state: TabState | null) => Promise<void>;
  getTab: (tabId: number) => Promise<TabState | undefined>;
  wait: (ms: number) => Promise<void>;
  now: () => number;
};

export type { TabState };

/** Chrome allows two captures a second. */
const CAPTURE_GAP = 550;

const typingKey = (url: string) => `typing:${originOf(url)}${routeKey(url)}`;

/** A project can join several addresses, so the route alone decides, not the origin. */
export const notesForPage = (notes: Note[], url: string): Note[] => {
  const key = routeKey(url);
  return notes.filter((note) => note.target === 'site' || note.page.routeKey === key);
};

export function createHandlers(store: Store, platform: Platform) {
  let queue: Promise<unknown> = Promise.resolve();
  let lastCapture = 0;

  async function projectFor(url: string): Promise<Project | undefined> {
    return store.findProjectByOrigin(originOf(url));
  }

  /** A page may only touch notes of its own project. */
  async function ownNote(noteId: string, sender: Sender): Promise<Note> {
    const note = await store.getNote(noteId);
    const project = note && (await store.getProject(note.projectId));
    if (!note || !project?.origins.includes(originOf(sender.url))) {
      throw new Error('That note does not belong to this site.');
    }
    return note;
  }

  async function hello(sender: Sender): Promise<HelloReply> {
    const project = await projectFor(sender.url);
    const notes = project ? (await store.listNotes(project.id)).notes : [];
    const typing = typingSchema.safeParse(await platform.local.get(typingKey(sender.url)));
    const state = await platform.getTab(sender.tabId);
    await platform.setTab(sender.tabId, { url: sender.url, picking: state?.picking ?? false });
    return {
      ok: true,
      ...(project ? { projectName: project.name } : {}),
      extraMasks: project?.extraMasks ?? [],
      devOrigins: project?.devOrigins ?? [],
      notes: notesForPage(notes, sender.url),
      ...(typing.success ? { typing: typing.data } : {}),
    };
  }

  async function takeShot(
    noteId: string,
    which: 'before' | 'now',
    sender: Sender,
  ): Promise<OkReply> {
    const wait = lastCapture + CAPTURE_GAP - platform.now();
    if (wait > 0) await platform.wait(wait);

    const measure = async (type: 'shot/measure' | 'shot/after') =>
      measureReplySchema.parse(await platform.send(sender.tabId, { type, noteId, which }));

    let after: MeasureReply | undefined;
    try {
      const before = await measure('shot/measure');
      if (!before.ok) throw new Error(before.error);
      let picture: Blob;
      try {
        lastCapture = platform.now();
        picture = await platform.capture(sender.tabId);
      } finally {
        // Always tell the page, so that it shows its own parts again.
        after = await measure('shot/after').catch(() => undefined);
      }
      if (!after?.ok) throw new Error('The page changed while the picture was taken.');
      // A field that moved during the capture could be uncovered, so drop the picture.
      if (!sameRects(before.hide, after.hide) || !sameRects([before.rect], [after.rect])) {
        throw new Error('The page moved while the picture was taken.');
      }
      const image = await platform.compose(picture, (size) =>
        planShot({
          viewport: before.viewport,
          image: size,
          rect: before.rect,
          hide: [...before.hide, ...(after?.ok ? after.hide : [])],
        }),
      );
      try {
        await store.putImage(noteId, which, image);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'QuotaExceededError') {
          throw new Error('Storage is full, so the picture was not kept.');
        }
        throw error;
      }
      return { ok: true };
    } catch (error) {
      const message = shotProblem(error);
      // A failed picture never loses the note: it only says why.
      if (which === 'before') {
        await store.updateNote(noteId, (note) => ({ ...note, imageError: message }));
      }
      return { ok: false, error: message };
    }
  }

  async function content(
    message: ContentMessage,
    sender: Sender,
  ): Promise<HelloReply | DraftReply | OkReply> {
    switch (message.type) {
      case 'overlay/hello':
        return hello(sender);
      case 'overlay/closed':
        await platform.setTab(sender.tabId, null);
        return { ok: true };
      case 'overlay/mode':
        await platform.setTab(sender.tabId, {
          ...(await platform.getTab(sender.tabId)),
          url: sender.url,
          picking: message.picking,
        });
        return { ok: true };
      case 'overlay/box': {
        const state = await platform.getTab(sender.tabId);
        await platform.setTab(sender.tabId, {
          url: sender.url,
          picking: state?.picking ?? false,
          box: message.box,
        });
        return { ok: true };
      }
      case 'note/draft': {
        // The address the browser reports wins over the one the page wrote.
        if (originOf(message.draft.page.url) !== originOf(sender.url)) {
          return { ok: false, error: 'The note does not match this page.' };
        }
        const draft = {
          ...message.draft,
          page: { ...message.draft.page, origin: originOf(sender.url) },
        };
        const { note, project } = await store.createNote(draft);
        await platform.local.remove(typingKey(sender.url));
        return { ok: true, note, projectName: project.name };
      }
      case 'note/patch': {
        await ownNote(message.id, sender);
        await store.updateNote(message.id, (note) => ({
          ...note,
          places: message.places
            ? message.places
            : note.places.map((place, i) => {
                const source = message.sources?.[i];
                return source ? { ...place, source } : place;
              }),
          page: message.framework ? { ...note.page, framework: message.framework } : note.page,
          attach: message.places ? 'attached' : (message.attach ?? note.attach),
        }));
        return { ok: true };
      }
      case 'shot/request': {
        await ownNote(message.noteId, sender);
        const next = queue.then(() => takeShot(message.noteId, message.which, sender));
        queue = next.catch(() => undefined);
        return next;
      }
      case 'typing/save':
        if (message.typing) await platform.local.set(typingKey(sender.url), message.typing);
        else await platform.local.remove(typingKey(sender.url));
        return { ok: true };
    }
  }

  return { content, takeShot };
}

export const CANNOT = "Chrome doesn't let extensions work on this page.";

/** Turns Chrome's reason for refusing to inject into words that say what to do. */
export function startProblem(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/file:\/\/|file scheme/i.test(text)) {
    return 'To note a file on your computer, open chrome://extensions, choose Details under DOMNote, and turn on "Allow access to file URLs".';
  }
  if (/chrome:|gallery|cannot be scripted/i.test(text)) return CANNOT;
  return 'Click the DOMNote icon on that tab to start.';
}

export function shotProblem(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/activeTab|all_urls|Cannot access|permission/i.test(text)) {
    return 'No picture: click the DOMNote icon on this tab first.';
  }
  return text.slice(0, 200) || 'The picture could not be taken.';
}

export type Handlers = ReturnType<typeof createHandlers>;
