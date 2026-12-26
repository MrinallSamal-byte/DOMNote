import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AppliesTo, Kind, StyleChange } from '../core/schema';
import { px } from './px';
import { TryPanel, type TryProps } from './try';

export type Draft = {
  kind: Kind;
  remark: string;
  textEdit?: { from: string; to: string } | undefined;
  tried?: StyleChange[] | undefined;
  appliesTo: AppliesTo;
  screenMode: 'any' | 'around';
  errors: string[];
  scope: 'page' | 'site';
};

export type BoxProps = {
  title: string;
  draft: Draft;
  /** How many elements look like the picked one. */
  similar: number;
  /** Show the screen-size row on narrower windows. */
  width: number;
  isPage: boolean;
  canStep: boolean;
  message: string | undefined;
  saving: boolean;
  position: { left: number; top: number };
  change: (patch: Partial<Draft>) => void;
  save: () => void;
  cancel: () => void;
  step: (direction: 'up' | 'down') => void;
  lostFocus: () => void;
  usePanel: boolean;
  typeInPanel: () => void;
  /** For one element: values can be tried on the page. */
  tryOn: { open: boolean; toggle: () => void; panel: TryProps } | null;
  /** For elements: more can be added to the same note. */
  more: { on: boolean; toggle: () => void } | null;
};

const KINDS: [Kind, string][] = [
  ['change', 'Change'],
  ['fix', 'Fix'],
  ['ask', 'Ask'],
];

const PLACEHOLDER: Record<Kind, string> = {
  change: 'What should change here?',
  fix: 'What is going wrong here?',
  ask: 'What do you want to know?',
};

/** Ignores clicks that a script made. */
const human = (act: () => void) => (event: Event) => {
  if (event.isTrusted) act();
};

export function NoteBox(props: BoxProps) {
  const { draft, similar, change } = props;
  const input = useRef<HTMLTextAreaElement>(null);
  // Before the next key can arrive: an ordinary effect runs a frame later, and the first
  // letters typed would go to the page.
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  const choice = <T extends string>(current: T, value: T, text: string, set: (v: T) => void) => (
    <button type="button" aria-pressed={current === value} onClick={human(() => set(value))}>
      {text}
    </button>
  );

  // The box grows and shrinks with what it shows, and its buttons must stay on screen.
  const frame = useRef<HTMLElement>(null);
  // Where the user has dragged the box, when what they are looking at was under it.
  const [moved, setMoved] = useState<{ left: number; top: number }>();
  useLayoutEffect(() => {
    const box = frame.current;
    if (!box) return;
    // While more is being added, the small box keeps to its corner.
    if (props.more?.on) {
      box.style.left = box.style.top = '';
      return;
    }
    const at = moved ?? props.position;
    const clamp = (value: number, size: number, room: number) =>
      `${Math.max(8, Math.min(value, room - size - 8))}px`;
    box.style.left = clamp(at.left, box.offsetWidth, window.innerWidth);
    box.style.top = clamp(at.top, box.offsetHeight, window.innerHeight);
  });

  const drag = (event: PointerEvent) => {
    const box = frame.current;
    if (!box || !event.isTrusted || (event.target as Element).closest('button')) return;
    event.preventDefault();
    const start = box.getBoundingClientRect();
    const from = { x: event.clientX, y: event.clientY };
    const head = event.currentTarget as HTMLElement;
    head.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) =>
      setMoved({
        left: start.left + next.clientX - from.x,
        top: start.top + next.clientY - from.y,
      });
    head.addEventListener('pointermove', move);
    head.addEventListener(
      'lostpointercapture',
      () => head.removeEventListener('pointermove', move),
      {
        once: true,
      },
    );
  };

  // Out of the way while more elements are clicked: the box would cover some of them.
  if (props.more?.on) {
    return (
      <section ref={frame} class="panel box adding" role="dialog" aria-label="New note">
        <header>
          <strong>{props.title}</strong>
        </header>
        <p class="note">Click the others. Click one again to take it off.</p>
        <div class="row end">
          <button type="button" aria-pressed="true" onClick={human(props.more.toggle)}>
            Done adding
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={frame}
      class={props.tryOn?.open ? 'panel box trying' : 'panel box'}
      style={px(props.position)}
      role="dialog"
      aria-label="New note"
    >
      <header class="grip" title="Drag to move this box" onPointerDown={drag}>
        <strong>{props.title}</strong>
        {props.canStep && (
          <>
            <button
              type="button"
              title="Pick the box around it (arrow up)"
              aria-label="Pick the box around it"
              onClick={human(() => props.step('up'))}
            >
              ↑
            </button>
            <button
              type="button"
              title="Go back down (arrow down)"
              aria-label="Go back down"
              onClick={human(() => props.step('down'))}
            >
              ↓
            </button>
          </>
        )}
      </header>
      {draft.textEdit && (
        <p class="change">
          Text: “{draft.textEdit.from}” → “{draft.textEdit.to}”
        </p>
      )}
      {props.more && (
        <div class="row" style={{ margin: '0 0 8px' }}>
          <button type="button" onClick={human(props.more.toggle)}>
            Add more elements
          </button>
          {props.tryOn && (
            <button
              type="button"
              aria-pressed={props.tryOn.open}
              onClick={human(props.tryOn.toggle)}
            >
              Try changes
            </button>
          )}
        </div>
      )}
      {props.tryOn?.open && <TryPanel {...props.tryOn.panel} />}
      <fieldset
        class="row"
        style={{ border: 0, padding: 0, margin: '0 0 8px' }}
        aria-label="Kind of note"
      >
        {KINDS.map(([value, text]) => choice(draft.kind, value, text, (kind) => change({ kind })))}
      </fieldset>
      <textarea
        ref={input}
        aria-label="Your note"
        placeholder={
          draft.textEdit || draft.tried?.length
            ? 'Anything else? (optional)'
            : PLACEHOLDER[draft.kind]
        }
        value={draft.remark}
        maxLength={4000}
        onInput={(event) => change({ remark: event.currentTarget.value })}
        onBlur={props.lostFocus}
      />
      {similar > 1 && (
        <div class="row">
          {choice<AppliesTo>(draft.appliesTo, 'this', 'Just this one', (appliesTo) =>
            change({ appliesTo }),
          )}
          {choice<AppliesTo>(
            draft.appliesTo,
            'all-similar',
            `All ${similar} like this`,
            (appliesTo) => change({ appliesTo }),
          )}
        </div>
      )}
      {props.width <= 1024 && (
        <div class="row">
          {choice(draft.screenMode, 'any', 'Any screen', (screenMode) => change({ screenMode }))}
          {choice(draft.screenMode, 'around', `Around ${props.width} px`, (screenMode) =>
            change({ screenMode }),
          )}
        </div>
      )}
      {props.isPage && (
        <div class="row">
          {choice(draft.scope, 'page', 'This page', (scope) => change({ scope }))}
          {choice(draft.scope, 'site', 'Whole site', (scope) => change({ scope }))}
        </div>
      )}
      {draft.kind === 'fix' && draft.errors.length > 0 && (
        <>
          <p class="note">Recent errors on this page, sent along with the note:</p>
          <ul class="errors">
            {draft.errors.map((error, i) => (
              <li key={`${i}-${error}`}>
                <span>{error}</span>
                <button
                  type="button"
                  aria-label="Remove this error"
                  onClick={human(() => change({ errors: draft.errors.filter((_, j) => j !== i) }))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {props.message && (
        <p class="note warn" role="alert">
          {props.message}
        </p>
      )}
      {props.usePanel && (
        <div class="row">
          <button type="button" onClick={human(props.typeInPanel)}>
            Type in the side panel instead
          </button>
        </div>
      )}
      <div class="row end">
        <button type="button" onClick={human(props.cancel)}>
          Cancel
        </button>
        <button
          type="button"
          class="primary"
          disabled={
            props.saving || (!draft.remark.trim() && !draft.textEdit && !draft.tried?.length)
          }
          onClick={human(props.save)}
        >
          Save note
        </button>
      </div>
      <p class="note">Ctrl or Cmd with Enter saves. Esc closes.</p>
    </section>
  );
}
