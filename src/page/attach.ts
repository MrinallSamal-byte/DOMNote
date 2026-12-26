// Finding each note's element again after the page changed. The scoring is in src/core.

import { type Candidate, decide, type StoredAnchor, storedAnchor } from '../core/anchor-score';
import type { Attach, Note, Place } from '../core/schema';
import { allElements, allRoots, isOwn, queryDeep, type Root } from './dom';
import {
  ancestorPath,
  around,
  cleanAttr,
  nameOf,
  roleOf,
  shapeKey,
  stableClasses,
  textOf,
} from './fingerprint';
import { maskSelector } from './mask';

const MAX_CANDIDATES = 50;

export type Found = { state: Attach; element: Element | null };

/** The place a note's pin belongs to: the shared parent of an area, else the first. */
export const pinPlace = (note: Note): Place | undefined =>
  note.places.find((p) => p.isParent) ?? note.places[0];

export function createAttacher(extraMasks: readonly string[] = []) {
  const mask = maskSelector(extraMasks);
  // Caches live for one pass over the notes: the page does not change during it.
  let roots: Root[] = [];
  const texts = new WeakMap<Element, string>();
  const raw = new WeakMap<Element, string>();
  // Look-alikes, worked out once for each tag in each root.
  const groups = new WeakMap<Node, Map<string, Map<string, Element[]>>>();
  const byTag = new Map<string, Element[]>();

  const text = (el: Element) => {
    let value = texts.get(el);
    if (value === undefined) {
      value = textOf(el, mask);
      texts.set(el, value);
    }
    return value;
  };
  const content = (el: Element) => {
    let value = raw.get(el);
    if (value === undefined) {
      value = el.textContent ?? '';
      raw.set(el, value);
    }
    return value;
  };
  function similarGroup(el: Element): { all: Element[]; index: number } {
    const root = el.getRootNode() as Root;
    let tags = groups.get(root);
    if (!tags) {
      tags = new Map();
      groups.set(root, tags);
    }
    let shapes = tags.get(el.localName);
    if (!shapes) {
      shapes = new Map();
      for (const other of root.querySelectorAll(CSS.escape(el.localName))) {
        const key = shapeKey(other);
        const list = shapes.get(key);
        if (list) list.push(other);
        else shapes.set(key, [other]);
      }
      tags.set(el.localName, shapes);
    }
    const all = (shapes.get(shapeKey(el)) ?? [el]).slice(0, 200);
    return { all, index: Math.min(all.indexOf(el) + 1, 200) || 1 };
  }
  const tagged = (tag: string) => {
    let list = byTag.get(tag);
    if (!list) {
      list = allElements(roots, CSS.escape(tag));
      byTag.set(tag, list);
    }
    return list;
  };

  function candidatesFor(place: Place, stored: StoredAnchor) {
    const found = new Set<Element>();
    const add = (elements: Iterable<Element>) => {
      for (const el of elements) {
        if (found.size >= MAX_CANDIDATES) return;
        if (!isOwn(el)) found.add(el);
      }
    };
    const bySelector = queryDeep(place.selector);
    add(bySelector);
    for (const attr of ['id', 'data-testid', 'data-test', 'data-cy']) {
      const value = place.attrs[attr];
      if (value) add(allElements(roots, `[${attr}="${CSS.escape(value)}"]`));
    }
    const same = tagged(place.tag);
    for (const wanted of [stored.text, stored.newText]) {
      if (!wanted) continue;
      // A cheap test first: the longest word of the stored text.
      const word = wanted.split(' ').sort((a, b) => b.length - a.length)[0] ?? '';
      add(same.filter((el) => content(el).includes(word) && text(el).includes(wanted)));
    }
    if (stored.role && stored.name) {
      add(same.filter((el) => roleOf(el) === stored.role && nameOf(el, mask) === stored.name));
    }
    // With little to go on, any element of the same tag and class is worth a look.
    if (found.size < 10) {
      add(same.filter((el) => stored.classes.every((c) => el.classList.contains(c))));
    }
    return { elements: [...found], bySelector };
  }

  function describe(el: Element, stored: StoredAnchor, bySelector: Element[]): Candidate {
    const group = similarGroup(el);
    const attr = (name: string) => {
      const value = el.getAttribute(name);
      return value ? cleanAttr(name, value) : undefined;
    };
    const own = text(el);
    // Read the same way as at capture, and only when the note had something to compare.
    const context = stored.before || stored.after ? around(el, mask) : { before: '', after: '' };
    return {
      id: attr('id'),
      testId: attr('data-testid') ?? attr('data-test') ?? attr('data-cy'),
      text: own,
      before: context.before,
      after: context.after,
      tag: el.localName,
      role: roleOf(el),
      name: nameOf(el, mask),
      classes: stableClasses(el.classList),
      path: ancestorPath(el),
      index: group.index,
      similar: group.all.length,
      selectorOnly: bySelector.length === 1 && bySelector[0] === el,
    };
  }

  function find(note: Note): Found {
    const place = pinPlace(note);
    if (!place) return { state: 'attached', element: null };
    const newText = note.textEdit?.to;
    const stored = storedAnchor(
      place,
      stableClasses(place.attrs.class ?? ''),
      newText ? newText.replace(/\s+/g, ' ').trim().slice(0, 200) : undefined,
    );
    const { elements, bySelector } = candidatesFor(place, stored);
    const decision = decide(
      stored,
      elements.map((el) => describe(el, stored, bySelector)),
    );
    return { state: decision.state, element: elements[decision.index] ?? null };
  }

  roots = allRoots();
  return find;
}

export type Attacher = (note: Note) => Found;
