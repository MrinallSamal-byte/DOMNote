// Reading the agent's reply. The input is whatever the user pastes: all of it is untrusted,
// size limited, and only ever shown as text.

import { z } from 'zod';
import { EXAMPLE_SUMMARY, label } from './brief';
import { collapse, cut, stripInvisible } from './clean';
import type { HistoryEntry, Note, ResultStatus } from './schema';
import { canTakeResult } from './status';

const MAX_INPUT = 1_000_000;
const MAX_RESULTS = 200;
const MAX_STRING = 2000;
const MAX_FILES = 50;

const text = z
  .string()
  .transform((value) => cut(stripInvisible(value), MAX_STRING))
  .catch('');

const replySchema = z.object({
  brief: z.string().max(100),
  results: z.array(z.unknown()).max(MAX_RESULTS),
});

const entrySchema = z.object({
  id: z.union([z.string().max(100), z.number()]),
  status: text.optional(),
  summary: text.optional(),
  question: text.optional(),
  files: z.array(z.unknown()).optional().catch(undefined),
});

export type ResultEntry = {
  id: string;
  status: ResultStatus;
  summary: string;
  question?: string;
  files: string[];
};

export type ParsedReply = { brief: string; entries: ResultEntry[]; unreadable: number };

export type ReadOutcome = { ok: true; reply: ParsedReply } | { ok: false; reason: string };

/** The text of the last fence named `domnote-result`, or undefined. */
function lastFence(input: string): string | undefined {
  const lines = input.split(/\r?\n/);
  let found: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const open = /^([ \t>]*)(`{3,}|~{3,})[ \t]*domnote-result\b/.exec(lines[i] ?? '');
    if (!open) continue;
    const prefix = open[1] ?? '';
    const marks = open[2] ?? '```';
    const body: string[] = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const bare = (lines[j] ?? '').replace(/^[ \t>]+/, '');
      if (bare.startsWith(marks) && /^[`~]+\s*$/.test(bare)) break;
      const line = lines[j] ?? '';
      body.push(line.startsWith(prefix) ? line.slice(prefix.length) : line);
    }
    found = body.join('\n');
    i = j;
  }
  return found;
}

/** Spans of balanced braces, in one pass, so long input stays fast. */
function objectSpans(input: string): [number, number][] {
  const spans: [number, number][] = [];
  const open: number[] = [];
  let inString = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"' || ch === '\n') inString = false;
      continue;
    }
    if (ch === '"' && open.length) inString = true;
    else if (ch === '{') open.push(i);
    else if (ch === '}' && open.length) spans.push([open.pop() ?? 0, i + 1]);
  }
  return spans;
}

function tryReply(json: string): z.infer<typeof replySchema> | 'too-many' | undefined {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return undefined;
  }
  const parsed = replySchema.safeParse(value);
  if (parsed.success) return parsed.data;
  return parsed.error.issues.some((i) => i.code === 'too_big' && i.path[0] === 'results')
    ? 'too-many'
    : undefined;
}

function lastObject(input: string): z.infer<typeof replySchema> | 'too-many' | undefined {
  const spans = objectSpans(input).sort((a, b) => b[1] - a[1]);
  let tries = 0;
  for (const [start, end] of spans) {
    const slice = input.slice(start, end);
    if (!slice.includes('"brief"') || !slice.includes('"results"')) continue;
    const reply = tryReply(slice);
    if (reply) return reply;
    if (++tries > 20) break;
  }
  return undefined;
}

const STATUSES: Record<string, ResultStatus> = {
  done: 'done',
  answered: 'answered',
  needs_answer: 'needs_answer',
  not_done: 'not_done',
};

/** `N4`, `n4` and `4` all mean note 4. */
function noteKey(id: string | number): string | undefined {
  const match = /^\s*n?0*(\d{1,9})\s*$/i.exec(String(id));
  return match ? `N${match[1]}` : undefined;
}

export function readReply(input: string): ReadOutcome {
  const bounded = input.length > MAX_INPUT ? input.slice(-MAX_INPUT) : input;
  const fenced = lastFence(bounded);
  let reply = fenced === undefined ? undefined : tryReply(fenced.trim());
  reply ??= lastObject(bounded);
  if (reply === 'too-many') {
    return { ok: false, reason: `The reply has more than ${MAX_RESULTS} results.` };
  }
  if (!reply) return { ok: false, reason: 'No result block could be read in that text.' };

  const entries = new Map<string, ResultEntry>();
  let unreadable = 0;
  for (const raw of reply.results) {
    const parsed = entrySchema.safeParse(raw);
    const id = parsed.success ? noteKey(parsed.data.id) : undefined;
    if (!parsed.success || !id) {
      unreadable++;
      continue;
    }
    const { status = '', summary = '', question, files = [] } = parsed.data;
    // The template that comes with the brief is not an answer.
    const untouched = summary === EXAMPLE_SUMMARY;
    const known = STATUSES[collapse(status).toLowerCase()];
    entries.set(id, {
      id,
      status: untouched ? 'missed' : (known ?? 'missed'),
      summary: untouched ? '' : summary,
      ...(question ? { question } : {}),
      files: untouched
        ? []
        : files
            .filter((f): f is string => typeof f === 'string' && f.trim() !== '')
            .slice(0, MAX_FILES)
            .map((f) => cut(stripInvisible(f), 500)),
    });
  }
  return {
    ok: true,
    reply: { brief: collapse(reply.brief), entries: [...entries.values()], unreadable },
  };
}

export type Applied = {
  /** The notes of the brief with their new status and history. Unchanged ones are left out. */
  changed: Note[];
  ignored: string[];
};

/**
 * Gives every note of the brief a result. A note with no entry is Missed. Notes the user has
 * already accepted or reopened keep their state.
 */
export function applyReply(
  notes: Note[],
  briefId: string,
  entries: ResultEntry[],
  now: string,
): Applied {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const changed: Note[] = [];
  const inBrief = new Set(notes.map(label));
  for (const note of notes) {
    if (note.deletedAt || !canTakeResult(note.status)) continue;
    const entry = byId.get(label(note));
    let status: ResultStatus = entry?.status ?? 'missed';
    if (status === 'done' && note.kind === 'ask') status = 'answered';
    const result: HistoryEntry = {
      at: now,
      type: 'result',
      briefId,
      status,
      summary: entry?.summary ?? '',
      files: entry?.files ?? [],
      ...(entry?.question ? { question: entry.question } : {}),
    };
    // A second paste of the same brief replaces what the first one said.
    const history = note.history.filter((h) => !(h.type === 'result' && h.briefId === briefId));
    changed.push({ ...note, status, history: [...history, result], updatedAt: now });
  }
  return { changed, ignored: entries.map((e) => e.id).filter((id) => !inBrief.has(id)) };
}

export type Tally = {
  total: number;
  done: number;
  missed: number;
  needsAnswer: number;
  notDone: number;
  waiting: number;
  deleted: number;
};

/** Counts for every note of a brief, by what the last reply to it said. */
export function tally(notes: Note[], briefId: string): Tally {
  const counts: Tally = {
    total: notes.length,
    done: 0,
    missed: 0,
    needsAnswer: 0,
    notDone: 0,
    waiting: 0,
    deleted: 0,
  };
  for (const note of notes) {
    if (note.deletedAt) {
      counts.deleted++;
      continue;
    }
    const result = [...note.history]
      .reverse()
      .find((h) => h.type === 'result' && h.briefId === briefId);
    if (result?.type !== 'result') counts.waiting++;
    else if (result.status === 'missed') counts.missed++;
    else if (result.status === 'needs_answer') counts.needsAnswer++;
    else if (result.status === 'not_done') counts.notDone++;
    else counts.done++;
  }
  return counts;
}

export function tallyText(t: Tally): string {
  const parts = [`${t.done} of ${t.total} done`];
  if (t.missed) parts.push(`${t.missed} missed`);
  if (t.needsAnswer)
    parts.push(`${t.needsAnswer} ${t.needsAnswer === 1 ? 'needs' : 'need'} your answer`);
  if (t.notDone) parts.push(`${t.notDone} not done`);
  if (t.waiting) parts.push(`${t.waiting} with no reply yet`);
  if (t.deleted) parts.push(`${t.deleted} deleted`);
  return parts.join(', ');
}

/** What to send the agent when its reply could not be read. */
export const askAgain = (briefId: string): string =>
  `Please reply again with only the result block for ${briefId}: a fenced block named domnote-result holding {"brief": "${briefId}", "results": [{"id": "N1", "status": "done", "files": [], "summary": ""}]} with one entry for every note in the brief.`;
