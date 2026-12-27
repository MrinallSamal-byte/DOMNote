// What the background worker does with each message. Chrome is passed in, so tests can run
// these with a stand-in. The worker may stop at any moment: nothing here is only in memory.

import {
  type ContentMessage,
  type DraftReply,
  type HelloReply,
  type MeasureReply,
  MOVED,
  measureReplySchema,
  type OkReply,
  type OverlayMessage,
  type TabState,
  typingSchema,
} from '../core/messages';
import { originOf, routeKey } from '../core/project';
import type { Note, Project } from '../core/schema';
import { readSettings } from '../core/settings';
import { around, planShot, sameRects, stayed } from '../core/shot';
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
  /** Opens the side panel beside a tab, on one note or on the list. */
  openPanel: (tabId: number, noteId: string | undefined) => Promise<void>;
  wait: (ms: number) => Promise<void>;
  now: () => number;
};

export type { TabState };

type Which = 'pick' | 'before' | 'now';

class Moved extends Error {}

/** A larger picture is kept all the same, but not sent back to be shown in the note box. */
const MAX_SHOWN = 1_500_000;

function toBase64(bytes: ArrayBuffer): string {
  const all = new Uint8Array(bytes);
  let text = '';
  // In pieces: a call takes only so many arguments.
  for (let i = 0; i < all.length; i += 8192) {
    text += String.fromCharCode(...all.subarray(i, i + 8192));
  }
  return btoa(text);
}

const pending = (shot: string) => `pick:${shot}`;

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
    const settings = readSettings(await platform.local.get('settings'));
    return {
      ok: true,
      ...settings,
      learned: (await store.listProjects()).some((p) => p.nextNumber > 1),
      ...(project ? { projectName: project.name } : {}),
      extraMasks: project?.extraMasks ?? [],
      devOrigins: project?.devOrigins ?? [],
      notes: notesForPage(notes, sender.url),
      ...(typing.success ? { typing: typing.data } : {}),
    };
  }

  /** One capture, with the page asked before and after where things were. */
  async function capture(key: string, which: Which, sender: Sender) {
    const wait = lastCapture + CAPTURE_GAP - platform.now();
    if (wait > 0) await platform.wait(wait);

    const measure = async (type: 'shot/measure' | 'shot/after') =>
      measureReplySchema.parse(await platform.send(sender.tabId, { type, noteId: key, which }));

    let after: MeasureReply | undefined;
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
    if (!after) throw new Error('The page changed while the picture was taken.');
    if (!after.ok) throw new (after.error === MOVED ? Moved : Error)(after.error);
    // A field that moved during the capture could be uncovered, and an element that moved
    // would be outlined in the wrong place, so both drop the picture.
    if (
      !sameRects(before.hide, after.hide) ||
      !stayed(before.rect, after.rect) ||
      before.viewport.width !== after.viewport.width ||
      before.viewport.height !== after.viewport.height
    ) {
      throw new Moved(MOVED);
    }
    const rect = around(before.rect, after.rect);
    const hide = [...before.hide, ...after.hide];
    return platform.compose(picture, (size) =>
      planShot({ viewport: before.viewport, image: size, rect, hide }),
    );
  }

  async function takeShot(key: string, which: Which, sender: Sender): Promise<OkReply> {
    try {
      // Something that moved once, such as a panel sliding in, has often stopped by now.
      const image = await capture(key, which, sender).catch((error: unknown) => {
        if (!(error instanceof Moved)) throw error;
        return capture(key, which, sender);
      });
      if (which === 'pick') await store.putPending(pending(key), image);
      else await keep(key, which, image);
      const { bytes, type, mark } = image;
      return {
        ok: true,
        ...(which === 'pick' && bytes.byteLength <= MAX_SHOWN
          ? { picture: { data: toBase64(bytes), type, mark } }
          : {}),
      };
    } catch (error) {
      const message = shotProblem(error);
      // A failed picture never loses the note: it only says why.
      if (which === 'pick') await platform.local.set(pending(key), message);
      return { ok: false, error: message };
    }
  }

  async function keep(
    noteId: string,
    which: 'before' | 'now',
    image: Omit<StoredImage, 'id' | 'noteId'>,
  ): Promise<void> {
    await store.putImage(noteId, which, image);
  }

  /** Gives a saved note the picture that was taken when its element was picked. */
  async function adopt(shot: string, noteId: string): Promise<void> {
    const key = pending(shot);
    try {
      const image = await store.getImage(key);
      if (!image) {
        const why = await platform.local.get(key);
        throw new Error(typeof why === 'string' ? why : 'The picture could not be taken.');
      }
      const { type, width, height, bytes, mark } = image;
      await keep(noteId, 'before', { type, width, height, bytes, mark });
    } catch (error) {
      const message = shotProblem(error);
      await store.updateNote(noteId, (note) => ({ ...note, imageError: message }));
    }
    await discard(shot);
  }

  async function discard(shot: string): Promise<void> {
    await store.dropImage(pending(shot));
    await platform.local.remove(pending(shot));
  }

  /** Pictures are taken and handed out one at a time, in the order they were asked for. */
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  }

  async function content(
    message: ContentMessage,
    sender: Sender,
  ): Promise<HelloReply | DraftReply | OkReply> {
    switch (message.type) {
      case 'overlay/hello':
        return hello(sender);
      case 'overlay/closed':
        await platform.setTab(sender.tabId, { url: sender.url, picking: false, hidden: true });
        return { ok: true };
      case 'overlay/mode':
        await platform.setTab(sender.tabId, {
          ...(await platform.getTab(sender.tabId)),
          url: sender.url,
          picking: message.picking,
        });
        return { ok: true };
      case 'overlay/dock':
        await platform.local.set('settings', {
          ...readSettings(await platform.local.get('settings')),
          dock: message.dock,
        });
        return { ok: true };
      case 'overlay/guide':
        await platform.local.set('settings', {
          ...readSettings(await platform.local.get('settings')),
          guide: message.guide,
        });
        return { ok: true };
      case 'panel/open':
        await platform.openPanel(sender.tabId, message.noteId);
        return { ok: true };
      case 'note/undo': {
        const note = await ownNote(message.id, sender);
        // Only what was just written. Anything older is deleted in the side panel, where a
        // page cannot reach.
        const age = platform.now() - Date.parse(note.createdAt);
        if (note.status !== 'open' || age > 60_000) {
          return { ok: false, error: 'That note is no longer new.' };
        }
        await store.deleteNote(note.id);
        return { ok: true };
      }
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
        const made = await store.createNote(draft).catch((error: unknown) => ({
          ok: false as const,
          error: isFull(error)
            ? 'Storage is full, so the note was not saved. Your text is still here.'
            : 'DOMNote could not save the note. Your text is still here.',
        }));
        if ('ok' in made) return made;
        const { note, project } = made;
        await platform.local.remove(typingKey(sender.url));
        // The page is not kept waiting, and does not need to still be there.
        const shot = message.shot;
        if (shot) void inTurn(() => adopt(shot, note.id)).catch(() => undefined);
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
        if (message.which !== 'pick') await ownNote(message.noteId, sender);
        return inTurn(() => takeShot(message.noteId, message.which, sender));
      }
      case 'shot/discard':
        await inTurn(() => discard(message.shot));
        return { ok: true };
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

const isFull = (error: unknown) =>
  error instanceof DOMException && error.name === 'QuotaExceededError';

export function shotProblem(error: unknown): string {
  if (isFull(error)) {
    return 'Storage is full, so the picture was not kept.';
  }
  const text = error instanceof Error ? error.message : String(error);
  if (/activeTab|all_urls|Cannot access|permission/i.test(text)) {
    return 'No picture: click the DOMNote icon on this tab first.';
  }
  return text.slice(0, 200) || 'The picture could not be taken.';
}

export type Handlers = ReturnType<typeof createHandlers>;
