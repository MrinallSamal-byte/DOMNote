import { describe, expect, it } from 'vitest';
import {
  type Candidate,
  decide,
  type StoredAnchor,
  score,
  similarity,
  storedAnchor,
} from '../../src/core/anchor-score';
import { emptySource } from '../../src/core/schema';
import { place } from './helpers';

const stored: StoredAnchor = {
  text: 'Buy',
  before: 'Pro $20 Five seats',
  after: 'Team $49',
  tag: 'button',
  role: 'button',
  name: 'Buy',
  classes: ['buy'],
  path: ['body', 'main', 'section.cards', 'article.card'],
  index: 2,
  similar: 3,
  textWasUnique: false,
};

const twin = (index: number, patch: Partial<Candidate> = {}): Candidate => ({
  text: 'Buy',
  before: ['Basic $9 One seat', 'Pro $20 Five seats', 'Team $49 Twenty seats'][index - 1] ?? '',
  after: ['Pro $20', 'Team $49', 'Page clicks'][index - 1] ?? '',
  tag: 'button',
  role: 'button',
  name: 'Buy',
  classes: ['buy'],
  path: ['body', 'main', 'section.cards', 'article.card'],
  index,
  similar: 3,
  selectorOnly: index === 2,
  ...patch,
});

describe('scoring', () => {
  it('gives 100 to the same element', () => {
    expect(score(stored, twin(2))).toBe(100);
  });

  it('leaves out signals the note never had and scales the rest to 100', () => {
    const bare: StoredAnchor = { ...stored, text: '', classes: [], path: [], similar: 1 };
    delete bare.role;
    delete bare.name;
    expect(score(bare, twin(2, { text: 'anything' }))).toBe(100);
    expect(score(bare, twin(1))).toBe(25);
  });

  it('measures text likeness', () => {
    expect(similarity('Sign up free', 'Sign up free')).toBe(1);
    expect(similarity('Sign up free', 'Sign up for free')).toBeGreaterThan(0.6);
    expect(similarity('Sign up free', 'Contact us')).toBeLessThan(0.3);
  });
});

describe('deciding', () => {
  it('attaches the one twin that stands out', () => {
    expect(decide(stored, [twin(1), twin(2), twin(3)])).toMatchObject({
      state: 'attached',
      index: 1,
    });
  });

  it('never attaches a twin that moved into the place of a deleted one', () => {
    // Pro is gone: Team is now number 2 and the selector points at it.
    const team = twin(3, { index: 2, similar: 2, selectorOnly: true });
    const decision = decide(stored, [twin(1, { similar: 2 }), team]);
    expect(decision.state).not.toBe('attached');
  });

  it('does not attach on a tie', () => {
    const two = [twin(2, { selectorOnly: false }), twin(2, { selectorOnly: false })];
    expect(decide(stored, two).state).toBe('maybe');
  });

  it('counts the new text of an applied edit', () => {
    const edited: StoredAnchor = {
      ...stored,
      text: 'Sign up free',
      newText: 'Start free',
      similar: 1,
      textWasUnique: true,
    };
    delete edited.name;
    const found = twin(2, { text: 'Start free', similar: 1 });
    expect(decide(edited, [found]).state).toBe('attached');
  });

  it('is lost when nothing is close', () => {
    const other = twin(1, {
      text: 'Read more',
      tag: 'a',
      role: 'link',
      name: 'Read more',
      classes: [],
      path: ['body'],
      similar: 1,
      selectorOnly: false,
    });
    expect(decide(stored, [other]).state).toBe('lost');
    expect(decide(stored, []).state).toBe('lost');
  });
});

describe('what is remembered of an element', () => {
  it.each([true, false])('whether its text stood once on the page: %s', (unique) => {
    // The clue as src/page/fingerprint.ts writes it.
    const clues = [{ kind: 'visible text', value: 'Buy Pro', unique }];
    const note = place({ source: { ...emptySource(), clues } });
    expect(storedAnchor(note, []).textWasUnique).toBe(unique);
  });
});
