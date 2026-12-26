import type { Note, ResultStatus, Status } from './schema';

// The status diagram of the design, as data. `sent -> reopened` is editing a note that has
// already gone out, and `sent -> sent` is handing the same note over again.
export const TRANSITIONS: Record<Status, readonly Status[]> = {
  open: ['sent'],
  sent: ['sent', 'done', 'answered', 'needs_answer', 'not_done', 'missed', 'reopened'],
  done: ['accepted', 'reopened'],
  answered: ['accepted', 'reopened'],
  needs_answer: ['reopened'],
  not_done: ['reopened'],
  missed: ['reopened'],
  accepted: ['reopened'],
  reopened: ['sent'],
};

export const ALL_STATUSES = Object.keys(TRANSITIONS) as Status[];

export const canMove = (from: Status, to: Status): boolean => TRANSITIONS[from].includes(to);

export function assertMove(from: Status, to: Status): void {
  if (!canMove(from, to)) throw new Error(`A ${from} note cannot become ${to}.`);
}

/**
 * Pasting a reply again for the same brief replaces what the first paste said, but never
 * touches a note that the user has already accepted or reopened.
 */
const REPLACEABLE: readonly Status[] = [
  'sent',
  'done',
  'answered',
  'needs_answer',
  'not_done',
  'missed',
];
export const canTakeResult = (from: Status): boolean => REPLACEABLE.includes(from);

export const RESULT_STATUSES: readonly ResultStatus[] = [
  'done',
  'answered',
  'needs_answer',
  'not_done',
  'missed',
];

export const STATUS_LABELS: Record<Status, string> = {
  open: 'Open',
  sent: 'Sent',
  done: 'Done',
  answered: 'Answered',
  needs_answer: 'Needs your answer',
  not_done: 'Not done',
  missed: 'Missed',
  accepted: 'Accepted',
  reopened: 'Reopened',
};

export const isForNextBrief = (note: Pick<Note, 'status' | 'deletedAt'>): boolean =>
  !note.deletedAt && (note.status === 'open' || note.status === 'reopened');
