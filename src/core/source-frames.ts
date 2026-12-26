// Turning React's development data into "file and line". Pure: the fetching lives in
// src/page/source-lookup.ts.

import { z } from 'zod';
import type { Loc, Source } from './schema';

/** What the page script sends back. It comes from the page's own world, so it is untrusted. */
export const probeAnswerSchema = z.object({
  levels: z
    .array(
      z.object({
        name: z.string().max(100).nullish(),
        stack: z
          .string()
          .max(40 * 2000)
          .nullish(),
        source: z
          .object({
            fileName: z.string().max(2000),
            lineNumber: z.number().int().min(1),
            columnNumber: z.number().int().min(0).nullish(),
          })
          .nullish(),
      }),
    )
    .max(12),
  framework: z.enum(['next', 'react', 'other']),
});
export type ProbeAnswer = z.infer<typeof probeAnswerSchema>;

export type RawFrame = { name: string; url: string; line: number; column: number };

const BOTTOM = /react[_-]stack[_-]bottom[_-]frame/;
const SKIP_NAME = /(^|\.)(jsx|jsxs|jsxDEV|fakeJSXCallSite|react_stack_top_frame)$|react-stack-top/;
const MAX_FRAMES = 40;

/** Parses the frames of a Chrome stack, from the innermost call outwards. */
export function parseStack(stack: string): RawFrame[] {
  const frames: RawFrame[] = [];
  for (const raw of stack.split('\n')) {
    if (frames.length >= MAX_FRAMES) break;
    let line = raw.trim().slice(0, 2000);
    if (!line.startsWith('at ')) continue;
    line = line.slice(3).replace(/^(async|new) /, '');

    let name = '';
    let location = line;
    if (line.endsWith(')')) {
      // Only the first " (" separates the name: route groups put brackets in file paths.
      const open = line.indexOf(' (');
      if (open !== -1) {
        name = line.slice(0, open);
        location = line.slice(open + 2, -1);
      }
    }
    if (BOTTOM.test(name)) break;
    if (SKIP_NAME.test(name)) continue;
    const match = /^(.*):(\d+):(\d+)$/.exec(location);
    if (!match) continue;
    const url = match[1] ?? '';
    if (!url || url.includes('<anonymous>')) continue;
    frames.push({ name, url, line: Number(match[2]), column: Number(match[3]) });
  }
  return frames;
}

export type FrameKind = 'next-server' | 'script' | 'ignore';

export function frameKind(frame: RawFrame, pageOrigin: string): FrameKind {
  if (/^about:\/\/React\/[^/]+\/file:\/\//.test(frame.url)) return 'next-server';
  if (/^https?:\/\//.test(frame.url)) {
    try {
      const url = new URL(frame.url);
      if (url.origin !== pageOrigin) return 'ignore';
      // Vite serves dependencies from here. No need to fetch their maps.
      if (url.pathname.includes('/node_modules/')) return 'ignore';
      return 'script';
    } catch {
      return 'ignore';
    }
  }
  return 'ignore';
}

/** The project folder, read from a Next.js server frame: the part before `/.next/`. */
export function rootFromServerFrame(url: string): string | undefined {
  const at = url.indexOf('file://');
  if (at === -1) return undefined;
  const path = normalise(url.slice(at + 'file://'.length));
  const next = path.indexOf('/.next/');
  return next === -1 ? undefined : path.slice(0, next);
}

const MARKERS = new Set(['src', 'app', 'pages', 'components', 'lib']);
const HOME = /^\/?(?:[A-Za-z]:\/)?(?:home|Users|Documents and Settings)\/[^/]+\//;

function normalise(file: string): string {
  let out = file;
  try {
    out = decodeURIComponent(out);
  } catch {
    // A stray % is part of the name.
  }
  return out.replace(/\\/g, '/').replace(/^\/([A-Za-z]:)/, '$1');
}

const isAbsolute = (path: string) => path.startsWith('/') || /^[A-Za-z]:/.test(path);

function fromMarker(path: string): string | undefined {
  const parts = path.split('/');
  const at = parts.findIndex((part) => MARKERS.has(part));
  return at === -1 ? undefined : parts.slice(at).join('/');
}

/**
 * `next dev some/folder` names server files from where it was started, such as
 * `apps/web/src/page.tsx`. When the start of the path repeats the end of the app's folder,
 * it is dropped, so that server and browser files are named the same way.
 */
function withoutRootTail(path: string, root: string): string {
  if (isAbsolute(path)) return path;
  const parts = path.split('/');
  for (let n = parts.length - 1; n > 0; n--) {
    const head = parts.slice(0, n);
    // A folder called "app" may hold an app router's "app": that is not a repeat.
    if (head.every((part) => MARKERS.has(part)) || !MARKERS.has(parts[n] ?? '')) continue;
    if (root.endsWith(`/${head.join('/')}`)) return parts.slice(n).join('/');
  }
  return path;
}

/**
 * A path relative to the project, or null for library code and anything generated.
 * It never returns an absolute path, because that can hold the user's name.
 */
export function tidyPath(file: string, root?: string): string | null {
  let path = normalise(file)
    .replace(/[?#].*$/, '')
    .replace(/^(turbopack|webpack-internal|webpack):\/*/, '/')
    .replace(/^file:\/\//, '');
  path = path.replace(/^\/?\[project\]\//, '').replace(/^\/?\([a-z-]+\)\//, '');
  path = path.replace(/^\/@fs\//, '/').replace(/^(\.\/)+/, '');
  if (!path || path.includes('\0')) return null;
  if (/(^|\/)(node_modules|\.next|\.vite|\.nuxt)(\/|$)/.test(path)) return null;
  if (/\[(turbopack|next)\]|^\/?external|^\/?builtin:/i.test(path)) return null;

  if (root && path.startsWith(`${normalise(root)}/`)) path = path.slice(normalise(root).length + 1);
  path = path.replace(/^(\.\.\/)+/, '');
  if (root) path = withoutRootTail(path, normalise(root));

  if (isAbsolute(path) || HOME.test(path)) {
    const inside = path.replace(HOME, '').replace(/^([A-Za-z]:)?\/+/, '');
    path = fromMarker(inside) ?? inside.split('/').pop() ?? '';
  }
  return path ? path.slice(0, 500) : null;
}

/** A location found for one level of the owner chain. Level 0 is the element itself. */
export type Level = { name?: string | undefined; loc?: Loc | undefined };

const INTERNAL_COMPONENT =
  /(Router|Boundary|Provider|Context|Handler|Template|Root|HotReload|Overlay|Segment|Metadata|Viewport|Outlet|Suspense|Fragment)$|^(LinkComponent|LoadableComponent|Image|__next|Forward|Anonymous)|^[a-z]/;

/** The component that wrote an element, for the label shown while hovering. */
export const componentOf = (levels: { name?: string | null | undefined }[]): string | undefined =>
  levels
    .slice(1)
    .map((level) => level.name)
    .find((name): name is string => !!name && !INTERNAL_COMPONENT.test(name));

const sameLoc = (a: Loc, b: Loc) => a.file === b.file && a.line === b.line && a.column === b.column;

/**
 * Puts the levels together. A component is named when the level inside it was written in a
 * project file, which leaves framework wrappers out.
 */
export function assembleSource(levels: Level[]): Omit<Source, 'clues'> {
  const rendered = levels[0]?.loc;
  const usedAt: Loc[] = [];
  const components: string[] = [];
  for (let i = 1; i < levels.length; i++) {
    const loc = levels[i]?.loc;
    if (loc && usedAt.length < 4 && !(rendered && sameLoc(rendered, loc))) {
      if (!usedAt.some((other) => sameLoc(other, loc))) usedAt.push(loc);
    }
    const name = levels[i]?.name;
    if (name && levels[i - 1]?.loc) components.unshift(name);
  }

  if (rendered || usedAt.length) {
    return { level: 'exact', ...(rendered ? { rendered } : {}), usedAt, components };
  }
  const names = levels
    .slice(1)
    .map((l) => l.name)
    .filter((name): name is string => !!name && !INTERNAL_COMPONENT.test(name))
    .slice(0, 6)
    .reverse();
  return { level: names.length ? 'component' : 'clues', usedAt: [], components: names };
}
