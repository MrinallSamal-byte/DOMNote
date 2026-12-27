// The short guide on the page for someone who has never made a note. It keeps no script of its
// own: which hint shows follows from what the person is doing, so it is never out of step.

import type { Settings } from './settings';

export type GuideStep = 'hold' | 'click' | 'write' | 'send';
export const GUIDE_STEPS: readonly GuideStep[] = ['hold', 'click', 'write', 'send'];

export type GuideNow = {
  guide: Settings['guide'];
  /** A note has been made before, on any site. */
  learned: boolean;
  /** Clicks pick right now. */
  picking: boolean;
  /** A note is being written. */
  writing: boolean;
};

/** Whether the first three hints are due. The last one follows the first note. */
export const isGuiding = ({ guide, learned }: Pick<GuideNow, 'guide' | 'learned'>): boolean =>
  guide === 'again' || (guide === 'new' && !learned);

export function guideStep(now: GuideNow): GuideStep | null {
  if (now.guide === 'last') return now.picking || now.writing ? null : 'send';
  if (!isGuiding(now)) return null;
  if (now.writing) return 'write';
  return now.picking ? 'click' : 'hold';
}
