import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AppliesTo, Kind, Rect, StyleChange } from '../core/schema';
import { Icon } from '../ui/icons';
import { drawThumb } from '../ui/thumb';
import { KIND_HINTS, KIND_LABELS, KIND_PLACEHOLDER, nameParts } from '../ui/words';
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

/** The picture taken at the pick: on its way, there, or not possible and why. */
export type Shot =
  | { state: 'wait' }
  | { state: 'there'; bytes: Uint8Array; type: string; mark?: Rect | undefined }
  | { state: 'none'; why: string };

export type Crumb = { name: string; here: boolean; pick: () => void; point: (on: boolean) => void };

export type BoxProps = {
  title: string;
  draft: Draft;
  shot: Shot;
  /** Takes the picture once more, when there is none. */
  retake: () => void;
  /** The boxes around the picked one, outermost first, and the way back down. */
  crumbs: Crumb[];
  /** How many elements look like the picked one. */
  similar: number;
  /** Show the screen-size row on narrower windows. */
  width: number;
  isPage: boolean;
  message: string | undefined;
  saving: boolean;
  /** Where a box of this size goes, clear of what is noted. */
  position: (width: number, height: number) => { left: number; top: number };
  mac: boolean;
  change: (patch: Partial<Draft>) => void;
  save: () => void;
  cancel: () => void;
  lostFocus: () => void;
  usePanel: boolean;
  typeInPanel: () => void;
  /** For one element: values can be tried on the page. */
  tryOn: { open: boolean; toggle: () => void; panel: TryProps } | null;
  /** For elements: more can be added to the same note. */
  more: { on: boolean; toggle: () => void } | null;
};

const KINDS = Object.keys(KIND_LABELS) as Kind[];

/** Ignores clicks that a script made. */
const human = (act: () => void) => (event: Event) => {
  if (event.isTrusted) act();
};

/** What was really captured, so that a wrong pick is seen before it is saved. */
function ShotView({ shot, retake }: { shot: Shot; retake: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (shot.state !== 'there' || !canvas.current) return;
    // A picture that will not draw is only a missing preview.
    void drawThumb(canvas.current, shot).catch(() => undefined);
  }, [shot]);
  if (shot.state === 'none') {
    return (
      <button
        type="button"
        class="btn shot"
        aria-label="Take the picture again"
        title={`${shot.why} Press to try again.`}
        onClick={human(retake)}
      >
        <Icon name="camera" />
      </button>
    );
  }
  return (
    <div class={shot.state === 'wait' ? 'shot wait' : 'shot'}>
      {shot.state === 'there' && (
        <canvas ref={canvas} role="img" aria-label="The picture that goes with this note" />
      )}
    </div>
  );
}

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
    const at = moved ?? props.position(box.offsetWidth, box.offsetHeight);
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
      { once: true },
    );
  };

  const { name, kind } = nameParts(props.title);

  // Out of the way while more elements are clicked: the box would cover some of them.
  if (props.more?.on) {
    return (
      <section ref={frame} class="panel box adding" role="dialog" aria-label="New note">
        <strong>{name}</strong>
        <p class="small">Click the other parts. Click one again to take it out.</p>
        <div class="end">
          <button type="button" class="btn main" onClick={human(props.more.toggle)}>
            Done adding
          </button>
        </div>
      </section>
    );
  }

  const says = !!draft.remark.trim() || !!draft.textEdit || !!draft.tried?.length;
  return (
    <section
      ref={frame}
      class={props.tryOn?.open ? 'panel box trying' : 'panel box'}
      role="dialog"
      aria-label="New note"
    >
      <header class="grip" title="Drag to move this box" onPointerDown={drag}>
        <div class="who">
          <strong>{name}</strong>
          {kind && <span class="kindword">{kind}</span>}
        </div>
        <ShotView shot={props.shot} retake={props.retake} />
        <button
          type="button"
          class="btn square"
          aria-label="Cancel"
          title="Cancel (Esc)"
          onClick={human(props.cancel)}
        >
          <Icon name="close" />
        </button>
      </header>
      {props.crumbs.length > 1 && (
        <nav class="crumbs" aria-label="Which box is meant">
          {props.crumbs.map((crumb, i) => (
            <>
              {i > 0 && <Icon name="next" />}
              <button
                key={i}
                type="button"
                aria-current={crumb.here ? 'true' : undefined}
                title={crumb.here ? 'This is what is noted' : `Note this ${crumb.name} instead`}
                onPointerEnter={() => crumb.point(true)}
                onPointerLeave={() => crumb.point(false)}
                onClick={human(crumb.pick)}
              >
                {crumb.name}
              </button>
            </>
          ))}
        </nav>
      )}
      <div class="body">
        {draft.textEdit && (
          <p class="reworded">
            <s>{draft.textEdit.from}</s> → {draft.textEdit.to}
          </p>
        )}
        <textarea
          ref={input}
          aria-label="Your note"
          placeholder={
            draft.textEdit || draft.tried?.length
              ? 'Anything else? (optional)'
              : KIND_PLACEHOLDER[draft.kind]
          }
          value={draft.remark}
          maxLength={4000}
          onInput={(event) => change({ remark: event.currentTarget.value })}
          onBlur={props.lostFocus}
        />
        <fieldset class="choice" aria-label="Kind of note">
          {KINDS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={draft.kind === value}
              title={KIND_HINTS[value]}
              onClick={human(() => change({ kind: value }))}
            >
              <span class={`dot ${value}`} />
              {KIND_LABELS[value]}
            </button>
          ))}
        </fieldset>
        {similar > 1 && (
          <fieldset class="choice" aria-label="Which ones">
            {choice<AppliesTo>(draft.appliesTo, 'this', 'Just this one', (appliesTo) =>
              change({ appliesTo }),
            )}
            {choice<AppliesTo>(
              draft.appliesTo,
              'all-similar',
              `All ${similar} like this`,
              (appliesTo) => change({ appliesTo }),
            )}
          </fieldset>
        )}
        {props.width <= 1024 && (
          <fieldset class="choice" aria-label="Which screens">
            {choice(draft.screenMode, 'any', 'Any screen', (screenMode) => change({ screenMode }))}
            {choice(draft.screenMode, 'around', `Around ${props.width} px`, (screenMode) =>
              change({ screenMode }),
            )}
          </fieldset>
        )}
        {props.isPage && (
          <fieldset class="choice" aria-label="How much">
            {choice(draft.scope, 'page', 'This page', (scope) => change({ scope }))}
            {choice(draft.scope, 'site', 'Whole site', (scope) => change({ scope }))}
          </fieldset>
        )}
        {props.more && (
          <div class="tools">
            {props.tryOn && (
              <button
                type="button"
                class="btn"
                aria-pressed={props.tryOn.open}
                title="Try another size, colour or words on the page"
                onClick={human(props.tryOn.toggle)}
              >
                <Icon name="try" />
                Try changes
              </button>
            )}
            <button
              type="button"
              class="btn"
              title="Put other parts of the page into this note too"
              onClick={human(props.more.toggle)}
            >
              <Icon name="more" />
              Add another part
            </button>
          </div>
        )}
        {props.tryOn?.open && <TryPanel {...props.tryOn.panel} />}
        {draft.kind === 'fix' && draft.errors.length > 0 && (
          <>
            <p class="small">Recent errors on this page go with the note:</p>
            <ul class="errors">
              {draft.errors.map((error, i) => (
                <li key={`${i}-${error}`}>
                  <span>{error}</span>
                  <button
                    type="button"
                    class="btn square"
                    aria-label="Remove this error"
                    onClick={human(() =>
                      change({ errors: draft.errors.filter((_, j) => j !== i) }),
                    )}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {props.message && (
          <p class="say" role="alert">
            {props.message}
          </p>
        )}
        {props.usePanel && (
          <div class="tools">
            <button type="button" class="btn" onClick={human(props.typeInPanel)}>
              <Icon name="panel" />
              Type in the side panel instead
            </button>
          </div>
        )}
        <div class="end">
          <button
            type="button"
            class="btn main"
            disabled={props.saving || !says}
            onClick={human(props.save)}
          >
            Save note
            {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: a kbd takes no focus, and its signs read badly */}
            <kbd aria-hidden="true">{props.mac ? '⌘ ↵' : 'Ctrl ↵'}</kbd>
          </button>
        </div>
      </div>
    </section>
  );
}
