// The one thing DOMNote keeps on the page. It says how picking works until there is a first
// note, and is only a small tab from then on. It can be dragged to any edge.

import { useRef } from 'preact/hooks';
import type { Dock as Place } from '../core/settings';
import { Logo } from '../ui/logo';
import { Menu } from '../ui/menu';
import type { PickMode } from './picker';

export type DockProps = {
  place: Place;
  mode: PickMode;
  /** The keys that switch picking on are down. */
  held: boolean;
  frozen: boolean;
  repin: boolean;
  /** The keys, as one name: Alt+Shift. */
  keys: string;
  /** Notes on this page. */
  count: number;
  /** There has been a note already, so nobody needs to be told how. */
  learned: boolean;
  /** The guide says what to do, so the bar does not say it again. */
  guiding: boolean;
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

/** What the mouse does now, in as few words as will do. */
const DOES: Record<PickMode, string> = {
  idle: '',
  element: 'Click a part to note it',
  text: 'Select the words to note',
  area: 'Drag over an area to note it',
};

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
    dragged.current = false;
    head.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      const dx = next.clientX - from.x;
      const dy = next.clientY - from.y;
      if (!dragged.current && Math.hypot(dx, dy) < 6) return;
      dragged.current = true;
      node.style.transform = `translate(${dx}px, ${dy}px)`;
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

  const { mode, held, repin, keys, count } = props;
  const how = `Hold ${keys} and click a part of the page.`;
  const hint = repin ? (
    'Click where the note belongs'
  ) : held ? (
    props.guiding ? null : (
      DOES.element
    )
  ) : mode !== 'idle' ? (
    DOES[mode]
  ) : props.learned || props.guiding ? null : (
    <>
      Hold <b>{keys}</b> and click
    </>
  );
  const text = (words: string, act: () => void) => (
    <button type="button" class="btn" onClick={human(act)}>
      {words}
    </button>
  );

  return (
    <div ref={bar} class={`panel dock ${props.place}`} role="toolbar" aria-label="DOMNote">
      <button
        type="button"
        class="home"
        title={`${how} Press here for your notes.`}
        aria-label={`Open the DOMNote side panel, ${count} ${count === 1 ? 'note' : 'notes'} on this page`}
        onPointerDown={drag}
        onClick={human(() => {
          if (!dragged.current) props.openPanel();
          dragged.current = false;
        })}
      >
        <Logo />
        {count > 0 && count}
      </button>
      {hint && <span class="hint">{hint}</span>}
      {props.frozen && text('Unfreeze', props.unfreeze)}
      {repin || mode !== 'idle'
        ? text(repin ? 'Cancel' : 'Done', () => props.setMode('idle'))
        : !held && (
            <Menu
              name="More"
              caption={how}
              items={[
                { text: 'Pick without holding keys', act: () => props.setMode('element') },
                { text: 'Note the whole page', act: props.page },
                'line',
                { text: 'Hide on this page', act: props.hide },
              ]}
            />
          )}
    </div>
  );
}
