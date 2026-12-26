import { shortFilePath } from './clean';
import type { Project } from './schema';

/** Path, plus the hash when it is a route. No query, no trailing slash. */
export function routeKey(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return '/';
  }
  const trim = (path: string) => path.replace(/\/+$/, '') || '/';
  // A file's whole path holds the user's name. Its folder and name tell pages apart.
  if (url.protocol === 'file:') url = new URL(`file://${shortFilePath(url.pathname)}${url.hash}`);
  if (/^#!?\//.test(url.hash)) {
    const route = url.hash.slice(url.hash.startsWith('#!') ? 2 : 1).split('?')[0] ?? '';
    const marker = url.hash.startsWith('#!') ? '#!' : '#';
    return `${trim(url.pathname)}${marker}${trim(route)}`;
  }
  return trim(url.pathname);
}

/** `file:` pages have the origin "null", so they share one name. */
export function originOf(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.protocol === 'file:') return 'file://';
    // The sample page is the extension's own, and not every parser gives it an origin.
    if (url.protocol === 'chrome-extension:') return `${url.protocol}//${url.host}`;
    return url.origin;
  } catch {
    return '';
  }
}

export function isLocalHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname === '::1'
  );
}

/** Where source lookups and error capture are allowed. Elsewhere no extra request is made. */
export function isDevAddress(raw: string, marked: readonly string[] = []): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    return isLocalHost(url.hostname) || marked.includes(url.origin);
  } catch {
    return false;
  }
}

export const KEY_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

export function newProjectKey(random: (max: number) => number = randomInt): string {
  let key = '';
  for (let i = 0; i < 4; i++) key += KEY_ALPHABET[random(KEY_ALPHABET.length)];
  return key;
}

function randomInt(max: number): number {
  const box = new Uint32Array(1);
  crypto.getRandomValues(box);
  return (box[0] ?? 0) % max;
}

export const briefId = (project: Pick<Project, 'key'>, sequence: number): string =>
  `DN-${project.key}-${sequence}`;

export function projectName(title: string, url: string): string {
  const fromTitle = title.split(/[|·•—–]| - /)[0]?.trim();
  if (fromTitle) return fromTitle.slice(0, 80);
  try {
    return new URL(url).host || 'Untitled';
  } catch {
    return 'Untitled';
  }
}

export const hasLocalOrigin = (project: Pick<Project, 'origins'>): boolean =>
  project.origins.some((origin) => isDevAddress(origin) || origin === 'file://');
