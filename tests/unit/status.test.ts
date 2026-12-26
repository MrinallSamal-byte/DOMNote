import { describe, expect, it } from 'vitest';
import type { Status } from '../../src/core/schema';
import { ALL_STATUSES, assertMove, canMove, canTakeResult } from '../../src/core/status';

// Written from the diagram in docs/DESIGN.md, not from the code.
const ALLOWED = new Set([
  'open>sent',
  'sent>sent',
  'sent>done',
  'sent>answered',
  'sent>needs_answer',
  'sent>not_done',
  'sent>missed',
  'sent>reopened',
  'done>accepted',
  'answered>accepted',
  'done>reopened',
  'answered>reopened',
  'needs_answer>reopened',
  'not_done>reopened',
  'missed>reopened',
  'accepted>reopened',
  'reopened>sent',
]);

describe('status changes', () => {
  it('knows nine statuses', () => {
    expect(ALL_STATUSES).toHaveLength(9);
  });

  it('allows exactly the changes in the diagram, and refuses all others', () => {
    for (const from of ALL_STATUSES) {
      for (const to of ALL_STATUSES) {
        expect(canMove(from, to), `${from} to ${to}`).toBe(ALLOWED.has(`${from}>${to}`));
      }
    }
  });

  it('throws on a forbidden change', () => {
    expect(() => assertMove('open', 'accepted')).toThrow();
    expect(() => assertMove('open', 'sent')).not.toThrow();
  });

  it('lets a second paste replace results but never an accepted or reopened note', () => {
    const open: Status[] = ['sent', 'done', 'answered', 'needs_answer', 'not_done', 'missed'];
    for (const status of ALL_STATUSES) expect(canTakeResult(status)).toBe(open.includes(status));
  });
});
