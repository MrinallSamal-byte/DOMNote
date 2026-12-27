// Messages between the parts of the extension. Each is checked on arrival.

import { z } from 'zod';
import {
  appliesToSchema,
  attachSchema,
  kindSchema,
  noteDraftSchema,
  noteSchema,
  placeSchema,
  rectSchema,
  sourceSchema,
  styleChangeSchema,
  textEditSchema,
} from './schema';
import { DOCK_PLACES, GUIDE, HOLD_KEYS } from './settings';

/** A remark that is still being typed, kept so that a reload does not lose it. */
export const typingSchema = z.object({
  kind: kindSchema,
  remark: z.string().max(4000),
  textEdit: textEditSchema.optional(),
  tried: z.array(styleChangeSchema).max(7).optional(),
  target: z.enum(['element', 'page', 'site']),
  selector: z.string().max(1000),
  /** What the element was called, to know it again. */
  label: z.string().max(300).optional(),
});
export type Typing = z.infer<typeof typingSchema>;

/** `pick` is a picture for a note not yet made; the others belong to a saved one. */
const whichSchema = z.enum(['pick', 'before', 'now']);

/** From the page to the background. */
export const contentMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('overlay/hello'),
    url: z.string().max(4000),
    title: z.string().max(500),
  }),
  z.object({ type: z.literal('overlay/closed') }),
  z.object({ type: z.literal('overlay/mode'), picking: z.boolean() }),
  z.object({ type: z.literal('overlay/dock'), dock: z.enum(DOCK_PLACES) }),
  z.object({ type: z.literal('overlay/guide'), guide: z.enum(['last', 'done']) }),
  // Opens the side panel, on one note or on the list.
  z.object({ type: z.literal('panel/open'), noteId: z.string().max(60).optional() }),
  // Takes back a note that has only just been saved.
  z.object({ type: z.literal('note/undo'), id: z.string().max(60) }),
  // The note box that is open on the page, so the side panel can offer the same one.
  z.object({
    type: z.literal('overlay/box'),
    box: z
      .object({
        /** One per note being written, so the panel never carries text from one to another. */
        id: z.string().max(60),
        title: z.string().max(300),
        similar: z.number().int().min(1),
        kind: kindSchema,
        remark: z.string().max(4000),
      })
      .nullable(),
  }),
  // `shot` names the picture taken when the element was picked.
  z.object({
    type: z.literal('note/draft'),
    draft: noteDraftSchema,
    shot: z.string().max(60).optional(),
  }),
  z.object({ type: z.literal('shot/discard'), shot: z.string().max(60) }),
  z.object({
    type: z.literal('note/patch'),
    id: z.string().max(60),
    sources: z.array(sourceSchema).max(12).optional(),
    framework: z.enum(['next', 'react', 'other']).optional(),
    attach: attachSchema.optional(),
    places: z.array(placeSchema).min(1).max(12).optional(),
  }),
  // For `pick`, the id is the one the page gave the picture: the note is not made yet.
  z.object({
    type: z.literal('shot/request'),
    noteId: z.string().max(60),
    which: whichSchema,
  }),
  z.object({
    type: z.literal('typing/save'),
    url: z.string().max(4000),
    typing: typingSchema.nullable(),
  }),
]);
export type ContentMessage = z.infer<typeof contentMessageSchema>;

/** From the side panel to the background. */
export const panelMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('page/goto'), noteId: z.string().max(60), takeNow: z.boolean() }),
  z.object({ type: z.literal('page/pick'), tabId: z.number().int() }),
  z.object({ type: z.literal('page/start'), tabId: z.number().int() }),
  z.object({ type: z.literal('page/repin'), tabId: z.number().int(), noteId: z.string().max(60) }),
  z.object({
    type: z.literal('page/note-box'),
    tabId: z.number().int(),
    kind: kindSchema,
    remark: z.string().max(4000),
    appliesTo: appliesToSchema,
  }),
  // The panel changed something. A message wakes the worker; a broadcast would not.
  z.object({ type: z.literal('notes/changed') }),
  z.object({
    type: z.literal('site/always-on'),
    tabId: z.number().int(),
    origin: z.string().max(300),
    on: z.boolean(),
  }),
]);
export type PanelMessage = z.infer<typeof panelMessageSchema>;

/** From the background to the page. */
export const overlayMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('overlay/start'), picking: z.boolean() }),
  z.object({ type: z.literal('overlay/stop') }),
  z.object({ type: z.literal('overlay/refresh') }),
  z.object({ type: z.literal('overlay/flash'), noteId: z.string(), takeNow: z.boolean() }),
  z.object({ type: z.literal('overlay/repin'), noteId: z.string() }),
  z.object({
    type: z.literal('overlay/save-box'),
    kind: kindSchema,
    remark: z.string().max(4000),
    appliesTo: appliesToSchema,
  }),
  z.object({
    type: z.literal('shot/measure'),
    noteId: z.string(),
    which: whichSchema,
  }),
  z.object({ type: z.literal('shot/after'), noteId: z.string(), which: whichSchema }),
]);
export type OverlayMessage = z.infer<typeof overlayMessageSchema>;

/** Worth another try, unlike the other reasons for no picture. */
export const MOVED = 'The page moved while the picture was taken.';

export const measureReplySchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    viewport: z.object({ width: z.number().positive(), height: z.number().positive() }),
    rect: rectSchema,
    hide: z.array(rectSchema).max(2000),
  }),
  z.object({ ok: z.literal(false), error: z.string().max(300) }),
]);
export type MeasureReply = z.infer<typeof measureReplySchema>;

export const helloReplySchema = z.object({
  ok: z.literal(true),
  projectName: z.string().optional(),
  extraMasks: z.array(z.string()),
  devOrigins: z.array(z.string()),
  hold: z.enum(HOLD_KEYS),
  keepPicking: z.boolean(),
  dock: z.enum(DOCK_PLACES),
  // Neither is worth losing sight of the notes for.
  guide: z.enum(GUIDE).catch('done'),
  /** A note has been made before, on any site. */
  learned: z.boolean().catch(true),
  notes: z.array(noteSchema),
  typing: typingSchema.optional(),
});
export type HelloReply = z.infer<typeof helloReplySchema>;

export const draftReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), note: noteSchema, projectName: z.string() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
export type DraftReply = z.infer<typeof draftReplySchema>;

export const okReplySchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  /** The picture just taken, so that the note box can show what was captured. */
  picture: z
    .object({
      data: z.string().max(3_000_000),
      type: z.string().max(40),
      mark: rectSchema.optional(),
    })
    .optional(),
});
export type OkReply = z.infer<typeof okReplySchema>;

export type PageBox = Extract<ContentMessage, { type: 'overlay/box' }>['box'];

/** What the background remembers about a tab, for the browser session. */
export const tabStateSchema = z.object({
  url: z.string().max(4000),
  picking: z.boolean(),
  /** The user closed DOMNote on this tab, so it does not come back by itself. */
  hidden: z.boolean().optional(),
  box: z
    .object({
      id: z.string().max(60),
      title: z.string().max(300),
      similar: z.number().int().min(1),
      kind: kindSchema,
      remark: z.string().max(4000),
    })
    .nullish(),
});
export type TabState = z.infer<typeof tabStateSchema>;
