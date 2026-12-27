import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AppliesTo, Kind, Rect, StyleChange } from '../core/schema';
import { Icon } from '../ui/icons';
import { Menu, type MenuItem } from '../ui/menu';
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
  /** The hint for someone who has never written one. */
  guide: ComponentChildren;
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

export function NoteBox(props: BoxProps) {
  const { draft, similar, change } = props;
  const input = useRef<HTMLTextAreaElement>(null);
  // Before the next key can arrive: an ordinary effect runs a frame later, and the first
  // letters typed would go to the page.
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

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

  const dragged = useRef(false);
  /** By the whole top line. A press on the name opens its menu, unless the mouse moves. */
  const drag = (event: PointerEvent) => {
    const box = frame.current;
    const button = (event.target as Element).closest('button');
    if (!box || !event.isTrusted || event.button !== 0) return;
    if (button && !button.classList.contains('which')) return;
    if (!button) event.preventDefault();
    const start = box.getBoundingClientRect();
    const from = { x: event.clientX, y: event.clientY };
    const held = button ?? (event.currentTarget as HTMLElement);
    dragged.current = false;
    held.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      const [dx, dy] = [next.clientX - from.x, next.clientY - from.y];
      if (!dragged.current && Math.hypot(dx, dy) < 4) return;
      dragged.current = true;
      setMoved({ left: start.left + dx, top: start.top + dy });
    };
    held.addEventListener('pointermove', move);
    held.addEventListener(
      'lostpointercapture',
      () => held.removeEventListener('pointermove', move),
      { once: true },
    );
  };
  /** The click that ends a drag is no press on the name. */
  const endDrag = (event: Event) => {
    if (dragged.current) event.stopPropagation();
    dragged.current = false;
  };

  const { name, kind } = nameParts(props.title);
  const { more, tryOn, shot } = props;

  // Out of the way while more elements are clicked: the box would cover some of them.
  if (more?.on) {
    return (
      <section ref={frame} class="panel box adding" role="dialog" aria-label="New note">
        <div class="who">
          <strong>{name}</strong>
          <span>Click others to add or remove</span>
          <button type="button" class="btn main" onClick={human(more.toggle)}>
            Done
          </button>
        </div>
      </section>
    );
  }

  const says = !!draft.remark.trim() || !!draft.textEdit || !!draft.tried?.length;
  const here = props.crumbs.findIndex((crumb) => crumb.here);
  /** Back to writing, which is what the box is for. */
  const then = (act: () => void) => () => {
    act();
    input.current?.focus({ preventScroll: true });
  };
  const items: MenuItem[] = [
    ...KINDS.map((value) => ({
      text: KIND_LABELS[value],
      hint: KIND_HINTS[value],
      checked: draft.kind === value,
      act: then(() => change({ kind: value })),
    })),
    ...(more || props.width <= 1024 ? (['line'] as const) : []),
    ...(more ? [{ text: 'Add another part', act: more.toggle }] : []),
    ...(props.width <= 1024
      ? [
          {
            text: `Only on screens around ${props.width} px`,
            checked: draft.screenMode === 'around',
            act: then(() =>
              change({ screenMode: draft.screenMode === 'around' ? 'any' : 'around' }),
            ),
          },
        ]
      : []),
  ];
  const tick = (text: string, on: boolean, set: (on: boolean) => void) => (
    <label class="check">
      <input
        type="checkbox"
        checked={on}
        onChange={(event) => event.isTrusted && set(event.currentTarget.checked)}
      />
      {text}
    </label>
  );
  const extra = [
    draft.textEdit && !tryOn?.open && (
      <p class="reworded">
        <s>{draft.textEdit.from}</s> → {draft.textEdit.to}
      </p>
    ),
    similar > 1 &&
      tick(`All ${similar} like this`, draft.appliesTo === 'all-similar', (on) =>
        change({ appliesTo: on ? 'all-similar' : 'this' }),
      ),
    props.isPage &&
      tick('The whole site', draft.scope === 'site', (on) =>
        change({ scope: on ? 'site' : 'page' }),
      ),
    draft.screenMode === 'around' && (
      <p class="lead">Only on screens around {props.width} px wide</p>
    ),
    draft.kind === 'fix' && draft.errors.length > 0 && (
      <ul class="errors" aria-label="Recent errors that go with the note">
        {draft.errors.map((error, i) => (
          <li key={`${i}-${error}`}>
            <span>{error}</span>
            <button
              type="button"
              class="btn quiet square"
              aria-label="Remove this error"
              onClick={human(() => change({ errors: draft.errors.filter((_, j) => j !== i) }))}
            >
              <Icon name="close" size={12} />
            </button>
          </li>
        ))}
      </ul>
    ),
    tryOn?.open && <TryPanel {...tryOn.panel} />,
    // The outline shows what was picked. A picture is only spoken of when there is none.
    shot.state === 'none' && (
      <p class="lead">
        {shot.why}{' '}
        <button type="button" class="link" onClick={human(props.retake)}>
          Take the picture again
        </button>
      </p>
    ),
    props.message && (
      <p class="warn" role="alert">
        {props.message}
      </p>
    ),
    props.usePanel && (
      <p>
        <button type="button" class="link" onClick={human(props.typeInPanel)}>
          Type in the side panel instead
        </button>
      </p>
    ),
  ].filter(Boolean);

  return (
    <section
      ref={frame}
      class={tryOn?.open ? 'panel box trying' : 'panel box'}
      role="dialog"
      aria-label="New note"
    >
      <header title="Drag to move" onPointerDown={drag} onClickCapture={endDrag}>
        <div class="who">
          {props.crumbs.length > 1 ? (
            <Menu
              name={`${name}. Pick a box around it or inside it`}
              class="which"
              items={props.crumbs.map((crumb, i) => ({
                text: crumb.name,
                checked: i === here,
                act: then(crumb.pick),
                point: crumb.point,
              }))}
            >
              <strong>{name}</strong>
              <Icon name="down" />
            </Menu>
          ) : (
            <strong>{name}</strong>
          )}
          {draft.kind === 'change' ? (
            kind && <span class="kindword">{kind}</span>
          ) : (
            <span class="kindword">{KIND_LABELS[draft.kind]}</span>
          )}
        </div>
        <button
          type="button"
          class="btn quiet square"
          aria-label="Cancel"
          title="Cancel (Esc)"
          onClick={human(props.cancel)}
        >
          <Icon name="close" />
        </button>
      </header>
      <textarea
        ref={input}
        aria-label="Your note"
        placeholder={
          draft.textEdit || draft.tried?.length ? 'Anything else?' : KIND_PLACEHOLDER[draft.kind]
        }
        value={draft.remark}
        maxLength={4000}
        onInput={(event) => change({ remark: event.currentTarget.value })}
        onBlur={props.lostFocus}
      />
      {extra.length > 0 && <div class="extra">{extra}</div>}
      <div class="end">
        <Menu name="More" items={items} />
        {tryOn && (
          <button
            type="button"
            class="btn quiet"
            aria-pressed={tryOn.open}
            title="Try another size, colour, spacing or wording on the page"
            onClick={human(tryOn.toggle)}
          >
            Try changes
          </button>
        )}
        <button
          type="button"
          class="btn main"
          title={props.mac ? '⌘ Enter' : 'Ctrl+Enter'}
          disabled={props.saving || !says}
          onClick={human(props.save)}
        >
          Save
        </button>
      </div>
      {props.guide}
    </section>
  );
}
