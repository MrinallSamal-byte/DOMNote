// Finding the file and line behind an element, on development addresses only. It runs after
// the note is saved. Any failure means "no exact source", never an error.

import { AnyMap, originalPositionFor, type TraceMap } from '@jridgewell/trace-mapping';
import { z } from 'zod';
import type { Loc, Source } from '../core/schema';
import {
  assembleSource,
  frameKind,
  type Level,
  type ProbeAnswer,
  parseStack,
  probeAnswerSchema,
  type RawFrame,
  rootFromServerFrame,
  tidyPath,
} from '../core/source-frames';

const TIME_LIMIT = 3000;
const MAX_MAP_BYTES = 20 * 1024 * 1024;
const MAX_FETCHES = 30;

const nextReplySchema = z.array(
  z.object({
    status: z.string(),
    value: z
      .object({
        originalStackFrame: z
          .object({
            file: z.string().max(2000).nullish(),
            line1: z.number().int().nullish(),
            column1: z.number().int().nullish(),
            ignored: z.boolean().nullish(),
          })
          .nullish(),
      })
      .nullish(),
  }),
);

function greet(view: Window, channel: string) {
  view.dispatchEvent(new CustomEvent('domnote-probe-hello', { detail: channel }));
}

/** Starts keeping the page's errors, for Fix notes. */
export function watchErrors(channel: string): void {
  greet(window, channel);
  window.dispatchEvent(new CustomEvent(`${channel}:watch-errors`));
}

export function readErrors(channel: string): string[] {
  let errors: string[] = [];
  const listen = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (typeof detail !== 'string' || detail.length > 100_000) return;
    try {
      const parsed = z.array(z.string().max(300)).max(20).safeParse(JSON.parse(detail));
      if (parsed.success) errors = parsed.data;
    } catch {
      // Untrusted: anything may arrive.
    }
  };
  window.addEventListener(`${channel}:errors-answer`, listen, true);
  window.dispatchEvent(new CustomEvent(`${channel}:errors`));
  window.removeEventListener(`${channel}:errors-answer`, listen, true);
  return errors;
}

/** Asks the page script about one element. It answers before `dispatchEvent` returns. */
export function askProbe(element: Element, channel: string): ProbeAnswer | null {
  const view = element.ownerDocument.defaultView;
  if (!view) return null;
  let answer: ProbeAnswer | null = null;
  const listen = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (typeof detail !== 'string' || detail.length > 1_000_000) return;
    try {
      const parsed = probeAnswerSchema.safeParse(JSON.parse(detail));
      if (parsed.success) answer = parsed.data;
    } catch {
      // Untrusted: anything may arrive.
    }
  };
  view.addEventListener(`${channel}:answer`, listen, true);
  try {
    greet(view, channel);
    element.dispatchEvent(new CustomEvent(`${channel}:source`, { bubbles: true, composed: true }));
  } finally {
    view.removeEventListener(`${channel}:answer`, listen, true);
  }
  return answer;
}

// One download per script and map for the life of the page.
const maps = new Map<string, Promise<TraceMap | null>>();

async function readText(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { signal, credentials: 'same-origin' });
  if (!response.ok) throw new Error('not found');
  if (Number(response.headers.get('content-length') ?? 0) > MAX_MAP_BYTES) {
    throw new Error('too large');
  }
  const text = await response.text();
  if (text.length > MAX_MAP_BYTES) throw new Error('too large');
  return text;
}

async function loadMap(
  url: string,
  origin: string,
  spend: () => boolean,
  signal: AbortSignal,
): Promise<TraceMap | null> {
  if (!spend()) return null;
  const script = await readText(url, signal);
  const comments = [...script.matchAll(/[#@]\s*sourceMappingURL=([^\s'"*]+)/g)];
  const reference = comments[comments.length - 1]?.[1];
  if (!reference) return null;
  let raw: string;
  let base = url;
  if (reference.startsWith('data:')) {
    const comma = reference.indexOf(',');
    const data = reference.slice(comma + 1);
    raw = reference.slice(0, comma).includes('base64')
      ? new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)))
      : decodeURIComponent(data);
  } else {
    const at = new URL(reference, url);
    // Only the development server itself is asked.
    if (at.origin !== origin || !spend()) return null;
    base = at.href;
    raw = await readText(base, signal);
  }
  return AnyMap(raw, base);
}

/** A map's source address as a project path, or null for library code. */
function pathOfSource(source: string, origin: string): string | null {
  if (source.startsWith(`${origin}/`)) {
    const path = new URL(source).pathname;
    // A real disk path, which some tools put into their maps.
    const onDisk = /^\/(home|Users|var|tmp|private|opt|mnt|Volumes|workspaces|[A-Za-z]:)\//.test(
      path,
    );
    return tidyPath(onDisk || path.startsWith('/@fs/') ? path : path.slice(1));
  }
  return tidyPath(source);
}

export type Lookup = Omit<Source, 'clues'>;

export async function resolveSource(answer: ProbeAnswer, pageUrl: string): Promise<Lookup> {
  const origin = new URL(pageUrl).origin;
  let budget = MAX_FETCHES;
  const spend = () => budget-- > 0;
  // One limit for the whole lookup, not one per request.
  const signal = AbortSignal.timeout(TIME_LIMIT);

  const stacks = answer.levels.map((level) => (level.stack ? parseStack(level.stack) : []));
  const server = stacks.flat().filter((f) => frameKind(f, origin) === 'next-server');
  const fromServer = server.length && spend() ? await askNext(server, origin, signal) : new Map();

  const fromScript = async (frame: RawFrame): Promise<Loc | null> => {
    let map = maps.get(frame.url);
    if (!map) {
      map = loadMap(frame.url, origin, spend, signal).catch(() => {
        // A failed download may work for the next note.
        maps.delete(frame.url);
        return null;
      });
      maps.set(frame.url, map);
    }
    const loaded = await map;
    if (!loaded) return null;
    const at = originalPositionFor(loaded, {
      line: frame.line,
      column: Math.max(0, frame.column - 1),
    });
    if (!at.source || !at.line) return null;
    const file = pathOfSource(at.source, origin);
    return file ? { file, line: at.line, column: (at.column ?? 0) + 1 } : null;
  };

  const levels: Level[] = [];
  for (const [i, level] of answer.levels.entries()) {
    let loc: Loc | undefined;
    if (level.source) {
      // React 18 records the line itself.
      const file = tidyPath(level.source.fileName);
      if (file) {
        const column = level.source.columnNumber;
        loc = { file, line: level.source.lineNumber, ...(column != null ? { column } : {}) };
      }
    }
    for (const frame of stacks[i] ?? []) {
      if (loc || signal.aborted) break;
      const kind = frameKind(frame, origin);
      if (kind === 'next-server') loc = fromServer.get(frameKey(frame)) ?? undefined;
      else if (kind === 'script') loc = (await fromScript(frame)) ?? undefined;
    }
    levels.push({ ...(level.name ? { name: level.name } : {}), ...(loc ? { loc } : {}) });
  }
  return assembleSource(levels);
}

const frameKey = (f: RawFrame) => `${f.url}:${f.line}:${f.column}`;

/** Next.js resolves its own server frames. The address is internal, so failures are quiet. */
async function askNext(
  frames: RawFrame[],
  origin: string,
  signal: AbortSignal,
): Promise<Map<string, Loc>> {
  const out = new Map<string, Loc>();
  const unique = [...new Map(frames.map((f) => [frameKey(f), f])).values()].slice(0, 40);
  try {
    const response = await fetch(`${origin}/__nextjs_original-stack-frames`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal,
      body: JSON.stringify({
        frames: unique.map((f) => ({
          file: f.url,
          methodName: f.name || '<unknown>',
          line1: f.line,
          column1: f.column,
          arguments: [],
        })),
        isServer: true,
        isEdgeServer: false,
        isAppDirectory: true,
      }),
    });
    if (!response.ok) return out;
    const reply = nextReplySchema.parse(await response.json());
    reply.forEach((item, i) => {
      const frame = unique[i];
      const found = item.value?.originalStackFrame;
      if (!frame || item.status !== 'fulfilled' || !found?.file || !found.line1) return;
      if (found.ignored) return;
      const file = tidyPath(found.file, rootFromServerFrame(frame.url));
      if (file) out.set(frameKey(frame), { file, line: found.line1, column: found.column1 ?? 1 });
    });
  } catch {
    // Not a Next.js server, or one that answers differently.
  }
  return out;
}
