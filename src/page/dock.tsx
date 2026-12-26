// The small bar DOMNote keeps on the page. It says how picking is switched on, turns solid
// while it is on, and can be dragged to any edge when it is in the way.

import { useRef } from 'preact/hooks';
import type { Dock as Place } from '../core/settings';
import { Icon } from '../ui/icons';
import { Logo } from '../ui/logo';
import type { PickMode } from './picker';

export type DockProps = {
  place: Place;
  mode: PickMode;
  /** The keys that switch picking on are down. */
  held: boolean;
  frozen: boolean;
  repin: boolean;
  /** The names of the keys, one by one. */
  keys: string[];
  /** Notes on this page. */
  count: number;
  move: (place: Place) => void;
  setMode: (mode: PickMode) => void;
  page: () => void;
  unfreeze: () => void;
  openPanel: () => void;
  hide: () => void;
};

const human = (act: () => void) => (event: Event) => {
  if (event.isTrusted) act();
};

const MODES: [PickMode, string, string][] = [
  ['element', 'Part', 'Note one part of the page (E)'],
  ['text', 'Words', 'Note some words: select them (T)'],
  ['area', 'Area', 'Note an area: drag over it (A)'],
];

export function Dock(props: DockProps) {
  const bar = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);

  /** Follows the mouse, then settles at the nearest edge. */
  const drag = (event: PointerEvent) => {
    const node = bar.current;
    if (!node || !event.isTrusted || event.button !== 0) return;
    const from = { x: event.clientX, y: event.clientY };
    const box = node.getBoundingClientRect();
    const head = event.currentTarget as HTMLElement;
    const base = getComputedStyle(node).transform;
    dragged.current = false;
    head.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      const dx = next.clientX - from.x;
      const dy = next.clientY - from.y;
      if (!dragged.current && Math.hypot(dx, dy) < 6) return;
      dragged.current = true;
      node.style.transform = `translate(${dx}px, ${dy}px) ${base === 'none' ? '' : base}`;
    };
    const drop = (next: PointerEvent) => {
      head.removeEventListener('pointermove', move);
      node.style.transform = '';
      if (!dragged.current) return;
      const x = (box.x + box.width / 2 + next.clientX - from.x) / innerWidth;
      const y = (box.y + box.height / 2 + next.clientY - from.y) / innerHeight;
      const side = x < 0.36 ? 'left' : x > 0.64 ? 'right' : 'middle';
      props.move(`${y < 0.5 ? 'top' : 'bottom'} ${side}`);
    };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', drop, { once: true });
  };

  const on = props.held || props.mode !== 'idle' || props.repin;
  const button = (
    icon: Parameters<typeof Icon>[0]['name'],
    name: string,
    title: string,
    act: () => void,
    extra = '',
  ) => (
    <button
      type="button"
      class={`btn square ${extra}`}
      title={title}
      aria-label={name}
      onClick={human(act)}
    >
      <Icon name={icon} />
    </button>
  );
  const unfreeze = props.frozen && (
    <button type="button" class="btn" onClick={human(props.unfreeze)}>
      <Icon name="play" />
      Unfreeze
    </button>
  );

  return (
    <div
      ref={bar}
      class={`panel dock ${props.place} ${on ? 'on' : ''}`}
      role="toolbar"
      aria-label="DOMNote"
    >
      <button
        type="button"
        class="home"
        title="Open the side panel. Drag to move this bar."
        aria-label={`Open the DOMNote side panel, ${props.count} ${props.count === 1 ? 'note' : 'notes'} on this page`}
        onPointerDown={drag}
        onClick={human(() => {
          if (!dragged.current) props.openPanel();
          dragged.current = false;
        })}
      >
        <Logo />
        {props.count > 0 && props.count}
      </button>
      {props.repin ? (
        <span class="hold">Click where the note belongs</span>
      ) : props.mode === 'idle' ? (
        <>
          <span class="hold">
            {props.held ? (
              <span>
                Click to note<span class="extra">, or drag for an area. Let go to stop.</span>
              </span>
            ) : (
              <>
                <span class="extra">Hold</span>
                {props.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
                <span>
                  <span class="extra">and </span>click
                </span>
              </>
            )}
          </span>
          <span class="sep" />
          {unfreeze}
          {!props.held && (
            <>
              {button('pick', 'Keep picking', 'Keep picking without holding keys', () =>
                props.setMode('element'),
              )}
              {button('page', 'Note the whole page', 'Note the whole page', props.page)}
            </>
          )}
          {button('close', 'Hide DOMNote on this page', 'Hide DOMNote on this page', props.hide)}
        </>
      ) : (
        <>
          {MODES.map(([mode, text, title]) => (
            <button
              key={mode}
              type="button"
              class="btn"
              title={title}
              aria-pressed={props.mode === mode}
              onClick={human(() => props.setMode(mode))}
            >
              {text}
            </button>
          ))}
          {button('page', 'Note the whole page', 'Note the whole page (P)', props.page, 'extra')}
          <span class="sep" />
          {unfreeze}
        </>
      )}
      {(props.mode !== 'idle' || props.repin) && (
        <button
          type="button"
          class="btn"
          title="Stop picking (Esc)"
          onClick={human(() => props.setMode('idle'))}
        >
          Done
        </button>
      )}
    </div>
  );
}
