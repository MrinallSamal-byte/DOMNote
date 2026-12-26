// Cleaning of text that came from a web page. It hides things that look like secrets and
// removes characters that can disguise what a text says. It is never applied to remarks,
// which are the user's own words.

export const HIDDEN = '[hidden]';

// Control characters (but not tab or line breaks), soft hyphen, zero-width characters and
// bidirectional overrides.
const INVISIBLE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb]|[\u{e0000}-\u{e007f}]/gu;

export const stripInvisible = (text: string): string => text.replace(INVISIBLE, '');

const KNOWN_SECRETS: RegExp[] = [
  // Private key blocks.
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  // JSON web tokens.
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g,
  // Vendor prefixes: OpenAI and Anthropic, Stripe, GitHub, GitLab, Slack, Google, AWS, npm, SendGrid.
  /\b(?:sk|pk|rk)[-_](?:live|test|proj|ant|svcacct)?[-_]?[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr|github_pat|glpat|npm|whsec|xox[abposr])[-_][A-Za-z0-9_-]{16,}/g,
  /\bAIza[A-Za-z0-9_-]{30,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/g,
  // name=value pairs whose name says it is a secret.
  /\b(?:api[_-]?key|secret|token|password|passwd|authorization)["']?\s*[:=]\s*["']?[^\s"'&,;<>]{8,}/gi,
];

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const DIGIT_RUN = /\b\d(?:[ -]?\d){12,18}\b/g;
const LONG_TOKEN = /[A-Za-z0-9_+=-]{32,}/g;

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

// Long class names and slugs are ordinary text. A random key mixes cases and digits and
// has no word-like shape.
function looksRandom(token: string): boolean {
  if (!/[a-z]/.test(token) || !/[A-Z]/.test(token) || !/\d/.test(token)) return false;
  const parts = token.split(/[-_]/);
  return parts.some((part) => part.length >= 20 && /\d/.test(part));
}

export function hideSecrets(text: string): string {
  let out = text;
  for (const pattern of KNOWN_SECRETS) out = out.replace(pattern, HIDDEN);
  out = out.replace(EMAIL, HIDDEN);
  out = out.replace(DIGIT_RUN, (run) => (passesLuhn(run.replace(/\D/g, '')) ? HIDDEN : run));
  return out.replace(LONG_TOKEN, (token) => (looksRandom(token) ? HIDDEN : token));
}

export const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Page text, ready to store: visible characters only, secrets hidden, one line, cut. */
export function cleanText(text: string, max: number): string {
  // Cut generously first so a huge text node cannot make the patterns slow.
  const bounded = text.slice(0, max * 4 + 200);
  return cut(collapse(hideSecrets(stripInvisible(bounded))), max);
}

/** Cuts at a code point, so an emoji is never split in half. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return text.slice(0, end);
}

const HOME_FOLDER =
  /^.*?[\\/](?:home|Users|Documents(?:%20| )and(?:%20| )Settings)[\\/][^\\/]+(?=[\\/]|$)/i;

/**
 * The end of a path on the user's disk: its folder and file name. The start is dropped
 * because it usually holds the user's name.
 */
export function shortFilePath(path: string): string {
  const parts = path.replace(HOME_FOLDER, '').split(/[\\/]/);
  return `/${parts
    .filter((part) => part && !/^[A-Za-z]:$/.test(part))
    .slice(-2)
    .join('/')}`;
}

/** Vite serves files from outside the project under `/@fs/` and their whole disk path. */
const hideServedDiskPath = (path: string) =>
  path.replace(/\/@fs\/.*$/, (served) => `/@fs/\u2026${shortFilePath(served.slice(4))}`);

const DISK_PATH =
  /(?<![\w.:/-])(?:file:\/\/\/?)?(?:[A-Za-z]:[\\/]|\/(?:home|Users|root|var|private|tmp|mnt|opt|srv|workspaces|Volumes)\/)[^\s:()'"<>]+/g;

/** For error lines, which often name files on the disk of whoever runs the site. */
export const hidePaths = (text: string): string =>
  text
    .replace(/\/@fs\/[^\s:()'"<>?#]+/g, hideServedDiskPath)
    .replace(DISK_PATH, (path) => `\u2026${shortFilePath(path)}`);

/**
 * Keeps the path and the names of query keys, never their values. A fragment stays only when
 * it is a route (`#/...` or `#!...`).
 */
export function cleanUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return cleanHref(raw);
  }
  if (url.protocol === 'data:' || url.protocol === 'blob:' || url.protocol === 'javascript:') {
    return `${url.protocol}${HIDDEN}`;
  }
  if (url.protocol === 'file:') {
    const route = /^#!?\//.test(url.hash) ? url.hash.split('?')[0] : '';
    return cut(hideSecrets(`file:///\u2026${shortFilePath(url.pathname)}${route}`), 2000);
  }
  url.username = '';
  url.password = '';
  const keys = [...new Set([...url.searchParams.keys()])];
  const query = keys.length ? `?${keys.map((k) => `${encodeURIComponent(k)}=`).join('&')}` : '';
  const hash = /^#!?\//.test(url.hash) ? url.hash.split('?')[0] : '';
  // `origin` is "null" for schemes such as file: and, in some parsers, extension pages.
  const origin = url.origin === 'null' ? `${url.protocol}//${url.host}` : url.origin;
  const base = `${origin}${hideServedDiskPath(url.pathname)}`;
  return cut(hideSecrets(`${base}${query}${hash}`), 2000);
}

/** The same rule for a relative `href` or `src`. */
export function cleanHref(raw: string): string {
  const value = stripInvisible(raw).trim();
  if (/^(data|blob|javascript):/i.test(value))
    return `${value.slice(0, value.indexOf(':') + 1)}${HIDDEN}`;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return cleanUrl(value);
  if (/^(mailto|tel):/i.test(value)) return `${value.slice(0, value.indexOf(':') + 1)}${HIDDEN}`;
  const [beforeHash = '', hash = ''] = splitOnce(value, '#');
  const [path = '', query = ''] = splitOnce(beforeHash, '?');
  const keys = [...new Set(query.split('&').map((pair) => pair.split('=')[0] ?? ''))].filter(
    Boolean,
  );
  const keptQuery = keys.length ? `?${keys.map((k) => `${k}=`).join('&')}` : '';
  const keptHash = /^!?\//.test(hash) ? `#${hash.split('?')[0]}` : '';
  return cut(hideSecrets(`${hideServedDiskPath(path)}${keptQuery}${keptHash}`), 500);
}

function splitOnce(text: string, separator: string): [string, string] {
  const at = text.indexOf(separator);
  return at === -1 ? [text, ''] : [text.slice(0, at), text.slice(at + 1)];
}
