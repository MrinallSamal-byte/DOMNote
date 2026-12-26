// Deciding whether an element on the page is still the one a note was written on.
// A wrong pin is worse than a missing one, so every doubt lands on "maybe" or "lost".

import type { Attach, Place } from './schema';

export type Candidate = {
  id?: string | undefined;
  testId?: string | undefined;
  /** Cleaned and cut exactly as at capture. */
  text: string;
  before: string;
  after: string;
  tag: string;
  role?: string | undefined;
  name?: string | undefined;
  /** Stable classes only. */
  classes: string[];
  path: string[];
  index: number;
  similar: number;
  /** The stored selector finds this element and no other. */
  selectorOnly: boolean;
};

export type StoredAnchor = {
  id?: string | undefined;
  testId?: string | undefined;
  text: string;
  /** New text of a text edit: after the AI applies it, this counts as a match too. */
  newText?: string | undefined;
  before: string;
  after: string;
  tag: string;
  role?: string | undefined;
  name?: string | undefined;
  classes: string[];
  path: string[];
  index: number;
  similar: number;
  /** The text occurred once on the page when the note was taken. */
  textWasUnique: boolean;
};

export const ATTACHED_AT = 70;
export const MAYBE_AT = 45;
export const LEAD = 10;

/** Dice coefficient over letter pairs, 0 to 1. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const pairs = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const pair = a.slice(i, i + 2);
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
  }
  let shared = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const pair = b.slice(i, i + 2);
    const left = pairs.get(pair) ?? 0;
    if (left > 0) {
      pairs.set(pair, left - 1);
      shared++;
    }
  }
  return (2 * shared) / (a.length - 1 + (b.length - 1));
}

function jaccard(a: string[], b: string[]): number {
  const left = new Set(a);
  const right = new Set(b);
  const union = new Set([...left, ...right]).size;
  if (!union) return 0;
  return [...left].filter((x) => right.has(x)).length / union;
}

/** Share of the stored ancestors found in the same order, counted from the element outwards. */
function pathOverlap(stored: string[], found: string[]): number {
  if (!stored.length) return 0;
  let j = found.length - 1;
  let hits = 0;
  for (let i = stored.length - 1; i >= 0 && j >= 0; i--) {
    let k = j;
    while (k >= 0 && found[k] !== stored[i]) k--;
    if (k >= 0) {
      hits++;
      j = k - 1;
    }
  }
  return hits / stored.length;
}

const idMatches = (s: StoredAnchor, c: Candidate) =>
  (!!s.id && s.id === c.id) || (!!s.testId && s.testId === c.testId);

export function score(stored: StoredAnchor, candidate: Candidate): number {
  let got = 0;
  let possible = 0;
  const signal = (weight: number, share: number) => {
    possible += weight;
    got += weight * share;
  };

  if (stored.id || stored.testId) signal(30, idMatches(stored, candidate) ? 1 : 0);
  if (stored.text) {
    const texts = stored.newText ? [stored.text, stored.newText] : [stored.text];
    const best = Math.max(...texts.map((t) => similarity(t, candidate.text)));
    signal(25, best > 0.6 ? best : 0);
  }
  signal(15, candidate.selectorOnly ? 1 : 0);
  if (stored.role && stored.name) {
    signal(10, stored.role === candidate.role && stored.name === candidate.name ? 1 : 0);
  }
  signal(5, stored.tag === candidate.tag ? 1 : 0);
  if (stored.classes.length) signal(5, jaccard(stored.classes, candidate.classes));
  if (stored.path.length) signal(5, pathOverlap(stored.path, candidate.path));
  if (stored.similar > 1) signal(5, stored.index === candidate.index ? 1 : 0);

  return possible ? Math.round((got / possible) * 100) : 0;
}

const sameContext = (s: StoredAnchor, c: Candidate) =>
  (!s.before || similarity(s.before, c.before) > 0.6) &&
  (!s.after || similarity(s.after, c.after) > 0.6);

/**
 * Whether anything besides position tells this element apart from its look-alikes. When
 * nothing does, a deleted element's twin would otherwise take its place and look certain.
 */
function isTellable(stored: StoredAnchor, candidate: Candidate, all: Candidate[]): boolean {
  if (idMatches(stored, candidate)) return true;
  const text = candidate.text;
  if (stored.textWasUnique && text && (text === stored.text || text === stored.newText)) {
    return all.filter((c) => c.text === text && c.tag === candidate.tag).length === 1;
  }
  const hadTwins = stored.similar > 1 || (!!stored.text && !stored.textWasUnique) || !stored.text;
  if (!hadTwins) return true;
  return candidate.similar === stored.similar && sameContext(stored, candidate);
}

export type Decision = { state: Attach; index: number; score: number };

export function decide(stored: StoredAnchor, candidates: Candidate[]): Decision {
  const ranked = candidates
    .map((candidate, index) => ({ index, candidate, score: score(stored, candidate) }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (!best || best.score < MAYBE_AT) return { state: 'lost', index: -1, score: best?.score ?? 0 };

  const second = ranked[1]?.score ?? 0;
  const sure =
    best.score >= ATTACHED_AT &&
    best.score - second >= LEAD &&
    best.score > second &&
    isTellable(stored, best.candidate, candidates);
  return { state: sure ? 'attached' : 'maybe', index: best.index, score: best.score };
}

/** The stored side of the comparison, read from a note's place. */
export function storedAnchor(
  place: Place,
  stableClasses: string[],
  newText?: string,
): StoredAnchor {
  return {
    id: place.attrs.id,
    testId: place.attrs['data-testid'] ?? place.attrs['data-test'] ?? place.attrs['data-cy'],
    text: place.text,
    newText,
    before: place.before,
    after: place.after,
    tag: place.tag,
    role: place.role,
    name: place.name,
    classes: stableClasses,
    path: place.path,
    index: place.index,
    similar: place.similar,
    textWasUnique: place.source.clues.some((c) => c.kind === 'visible text' && c.unique),
  };
}
