import type { Note, NoteDraft, Place } from '../../src/core/schema';
import { emptySource } from '../../src/core/schema';

export function place(patch: Partial<Place> = {}): Place {
  return {
    label: '"Buy Pro" button',
    tag: 'button',
    selector: 'main > button',
    path: ['body', 'main'],
    attrs: {},
    text: 'Buy Pro',
    before: '',
    after: '',
    html: '<button>Buy Pro</button>',
    styles: { 'font-size': '16px' },
    rect: { x: 10, y: 10, width: 82, height: 32 },
    index: 1,
    similar: 1,
    source: emptySource(),
    ...patch,
  };
}

export function draft(patch: Partial<NoteDraft> = {}): NoteDraft {
  return {
    kind: 'change',
    target: 'element',
    remark: 'Make this button bigger on phones.',
    appliesTo: 'unset',
    screen: { mode: 'any', width: 390, height: 844, dpr: 2 },
    page: {
      url: 'http://localhost:3000/',
      origin: 'http://localhost:3000',
      routeKey: '/',
      title: 'Shop',
    },
    places: [place()],
    errors: [],
    ...patch,
  };
}

export function note(number: number, patch: Partial<Note> = {}): Note {
  return {
    ...draft(),
    id: `note-${number}`,
    projectId: 'project-1',
    number,
    status: 'open',
    history: [],
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z',
    ...patch,
  };
}

/** A repeatable random number generator. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}
