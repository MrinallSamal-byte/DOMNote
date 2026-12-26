import { z } from 'zod';

// Everything that crosses a border (message, database, file, pasted text) is parsed with these.
// Sizes are capped so a hostile page or file cannot fill the store.

export const LIMITS = {
  remark: 4000,
  short: 300,
  text: 200,
  html: 600,
  url: 2000,
  places: 12,
  errors: 5,
  notesPerFile: 5000,
} as const;

const str = (max: number) => z.string().max(max);
const finite = z.number().finite();

export const rectSchema = z.object({ x: finite, y: finite, width: finite, height: finite });

export const locSchema = z.object({
  file: str(500),
  line: z.number().int().min(1),
  column: z.number().int().min(0).optional(),
});

export const clueSchema = z.object({
  kind: str(40),
  value: str(LIMITS.short),
  unique: z.boolean(),
});

export const sourceSchema = z.object({
  level: z.enum(['exact', 'component', 'clues']),
  rendered: locSchema.optional(),
  usedAt: z.array(locSchema).max(8),
  components: z.array(str(100)).max(16),
  clues: z.array(clueSchema).max(24),
});

export const placeSchema = z.object({
  label: str(LIMITS.short),
  tag: str(60),
  selector: str(1000),
  path: z.array(str(120)).max(40),
  attrs: z.record(str(60), str(500)),
  role: str(60).optional(),
  name: str(LIMITS.text).optional(),
  text: str(LIMITS.text),
  before: str(60),
  after: str(60),
  html: str(LIMITS.html),
  styles: z.record(str(60), str(200)),
  rect: rectSchema,
  index: z.number().int().min(1),
  similar: z.number().int().min(1),
  source: sourceSchema,
  // Selected words, for a note on a text selection.
  quote: z.object({ text: str(1000), before: str(60), after: str(60) }).optional(),
  // In an area note, the one place that holds the others.
  isParent: z.boolean().optional(),
});

export const kindSchema = z.enum(['change', 'fix', 'ask']);
export const targetSchema = z.enum(['element', 'elements', 'text', 'area', 'page', 'site']);
export const appliesToSchema = z.enum(['this', 'all-similar', 'unset']);
export const attachSchema = z.enum(['attached', 'maybe', 'lost']);

export const statusSchema = z.enum([
  'open',
  'sent',
  'done',
  'answered',
  'needs_answer',
  'not_done',
  'missed',
  'accepted',
  'reopened',
]);

export const resultStatusSchema = z.enum([
  'done',
  'answered',
  'needs_answer',
  'not_done',
  'missed',
]);

export const historyEntrySchema = z.discriminatedUnion('type', [
  z.object({ at: str(40), type: z.literal('sent'), briefId: str(40) }),
  z.object({
    at: str(40),
    type: z.literal('result'),
    briefId: str(40),
    status: resultStatusSchema,
    summary: str(2000),
    files: z.array(str(500)).max(50),
    question: str(2000).optional(),
  }),
  z.object({ at: str(40), type: z.literal('followup'), text: str(LIMITS.remark) }),
]);

export const screenSchema = z.object({
  mode: z.enum(['any', 'around']),
  width: z.number().int().min(1).max(100_000),
  height: z.number().int().min(1).max(100_000),
  dpr: z.number().min(0.1).max(10),
});

export const pageSchema = z.object({
  url: str(LIMITS.url),
  origin: str(300),
  routeKey: str(LIMITS.url),
  title: str(LIMITS.short),
  framework: z.enum(['next', 'react', 'other']).optional(),
});

export const STYLE_PROPERTIES = [
  'font-size',
  'color',
  'background-color',
  'padding',
  'margin',
  'width',
  'height',
] as const;

// Only forms a browser itself writes, so that nothing from a page can pass as an instruction.
const LENGTH = String.raw`-?\d{1,5}(\.\d{1,6})?px`;
const CSS_VALUE = new RegExp(
  `^(#[0-9a-f]{6}|rgba?\\([\\d., ]{1,40}\\)|${LENGTH}( ${LENGTH}){0,3}|auto|normal)$`,
  'i',
);

/** A value the user tried on the page: what it was and what they set. */
export const styleChangeSchema = z.object({
  property: z.enum(STYLE_PROPERTIES),
  from: str(80).regex(CSS_VALUE),
  to: str(40).regex(CSS_VALUE),
});

export const textEditSchema = z.object({ from: str(LIMITS.remark), to: str(LIMITS.remark) });

const noteContent = {
  kind: kindSchema,
  target: targetSchema,
  remark: str(LIMITS.remark),
  textEdit: textEditSchema.optional(),
  tried: z.array(styleChangeSchema).max(STYLE_PROPERTIES.length).optional(),
  appliesTo: appliesToSchema,
  screen: screenSchema,
  page: pageSchema,
  places: z.array(placeSchema).max(LIMITS.places),
  area: rectSchema.optional(),
  errors: z.array(str(LIMITS.short)).max(LIMITS.errors),
};

type Content = {
  target: string;
  places: unknown[];
  remark: string;
  textEdit?: unknown;
  tried?: unknown[] | undefined;
};

const hasPlaces = (n: Content) =>
  n.target === 'page' || n.target === 'site' ? n.places.length === 0 : n.places.length >= 1;
const saysSomething = (n: Content) =>
  n.remark.trim() !== '' || n.textEdit !== undefined || !!n.tried?.length;

/** What the page sends. It has no number: only the database hands numbers out. */
export const noteDraftSchema = z
  .object(noteContent)
  .refine(hasPlaces, 'places do not fit the target')
  .refine(saysSomething, 'a note needs a remark or a change');

export const noteSchema = z.object({
  id: str(60),
  projectId: str(60),
  number: z.number().int().min(1),
  ...noteContent,
  imageId: str(60).optional(),
  imageError: str(LIMITS.short).optional(),
  nowImageId: str(60).optional(),
  attach: attachSchema.optional(),
  status: statusSchema,
  history: z.array(historyEntrySchema).max(500),
  createdAt: str(40),
  updatedAt: str(40),
  deletedAt: str(40).optional(),
  /** Deleted for good: only the number and where it was sent are left. */
  erased: z.boolean().optional(),
});

export const projectSchema = z.object({
  id: str(60),
  key: str(8),
  name: str(LIMITS.short),
  origins: z.array(str(300)).max(50),
  devOrigins: z.array(str(300)).max(50).default([]),
  nextNumber: z.number().int().min(1),
  nextBrief: z.number().int().min(1),
  extraMasks: z.array(str(300)).max(100),
  createdAt: str(40),
  updatedAt: str(40),
});

export const briefSchema = z.object({
  id: str(40),
  projectId: str(60),
  noteIds: z.array(str(60)).max(LIMITS.notesPerFile),
  // A follow-up or a very large brief can be long, but not unbounded.
  text: str(2_000_000),
  followUpTo: str(40).optional(),
  createdAt: str(40),
  resultAt: str(40).optional(),
});

export type Rect = z.infer<typeof rectSchema>;
export type Loc = z.infer<typeof locSchema>;
export type Clue = z.infer<typeof clueSchema>;
export type StyleChange = z.infer<typeof styleChangeSchema>;
export type StyleProperty = StyleChange['property'];
export type Source = z.infer<typeof sourceSchema>;
export type Place = z.infer<typeof placeSchema>;
export type Kind = z.infer<typeof kindSchema>;
export type Target = z.infer<typeof targetSchema>;
export type AppliesTo = z.infer<typeof appliesToSchema>;
export type Attach = z.infer<typeof attachSchema>;
export type Status = z.infer<typeof statusSchema>;
export type ResultStatus = z.infer<typeof resultStatusSchema>;
export type HistoryEntry = z.infer<typeof historyEntrySchema>;
export type Screen = z.infer<typeof screenSchema>;
export type PageInfo = z.infer<typeof pageSchema>;
export type NoteDraft = z.infer<typeof noteDraftSchema>;
export type Note = z.infer<typeof noteSchema>;
export type Project = z.infer<typeof projectSchema>;
export type Brief = z.infer<typeof briefSchema>;

export const emptySource = (): Source => ({
  level: 'clues',
  usedAt: [],
  components: [],
  clues: [],
});
