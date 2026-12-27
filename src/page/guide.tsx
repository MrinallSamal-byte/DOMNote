// One hint at a time, next to the thing it talks about: above the toolbar, or in the note box.
// The page stays usable under it: only its button takes clicks.

import type { ComponentChildren } from 'preact';
import { GUIDE_STEPS, type GuideStep } from '../core/guide';
import type { Dock } from '../core/settings';
import { Logo } from '../ui/logo';

export type GuideProps = {
  step: GuideStep;
  keys: string;
  /** Picking is on because the keys are down, not because it was switched on. */
  held: boolean;
  end: () => void;
};

const WORDS: Record<GuideStep, (props: GuideProps) => ComponentChildren> = {
  hold: ({ keys }) => (
    <>
      Hold <b>{keys}</b> and move the mouse over the page.
    </>
  ),
  click: ({ held }) =>
    held ? 'Keep holding, and click what you want changed.' : 'Click what you want changed.',
  write: () => (
    <>
      Say what should change, in your own words. Then press <b>Save</b>.
    </>
  ),
  send: () => (
    <>
      Saved. Note as much as you like, on any page. Press <Logo /> to copy it all for your AI.
    </>
  ),
};

export function Guide(props: GuideProps & { place?: Dock; raised?: boolean }) {
  const { step, place, raised } = props;
  const last = step === 'send';
  return (
    <section
      class={place ? `panel guide ${place} ${raised ? 'raised' : ''}` : 'guide inside'}
      aria-label="How DOMNote works"
    >
      <p aria-live="polite">{WORDS[step](props)}</p>
      <div class="row">
        <span class="lead">
          {GUIDE_STEPS.indexOf(step) + 1} of {GUIDE_STEPS.length}
        </span>
        <button
          type="button"
          class={last ? 'btn' : 'btn quiet'}
          onClick={(event) => event.isTrusted && props.end()}
        >
          {last ? 'Got it' : 'Skip the guide'}
        </button>
      </div>
    </section>
  );
}
