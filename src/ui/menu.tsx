// A small menu behind one button: for what is useful now and then, and in the way otherwise.
// The page and the side panel use the same one.

import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './icons';

export type MenuItem =
  | {
      text: string;
      hint?: string;
      /** One of several, or a thing that is on or off. */
      checked?: boolean;
      danger?: boolean;
      act: () => void;
      /** The mouse or the focus came to it, or left. */
      point?: (on: boolean) => void;
    }
  | 'line';

type Open = { close: (refocus: boolean) => void; move: (by: number | 'first' | 'last') => void };
let open: Open | null = null;

export const closeMenu = () => open?.close(false);

/**
 * Keys for the menu that is open. On a page they never reach the menu itself, because the
 * page's own shortcuts must not hear them: the overlay hands them over here.
 */
export function menuKey(event: KeyboardEvent): boolean {
  if (!open) return false;
  if (event.key === 'Escape') open.close(true);
  else if (event.key === 'ArrowDown') open.move(1);
  else if (event.key === 'ArrowUp') open.move(-1);
  else if (event.key === 'Home') open.move('first');
  else if (event.key === 'End') open.move('last');
  else {
    if (event.key === 'Tab') open.close(false);
    return false;
  }
  return true;
}

export type MenuProps = {
  /** What the button is for, when its own words do not say it. */
  name: string;
  items: MenuItem[];
  /** A line at the top that is not a choice. */
  caption?: string;
  class?: string;
  children?: ComponentChildren;
};

export function Menu({ name, items, caption, class: look, children }: MenuProps) {
  const [shown, setShown] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const [from, menu] = [button.current, list.current];
    if (!shown || !from || !menu) return;
    const at = from.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = menu;
    const under = at.bottom + 6;
    const top = under + height <= innerHeight - 8 ? under : at.top - height - 6;
    const left = at.left + width <= innerWidth - 8 ? at.left : at.right - width;
    menu.style.top = `${Math.max(8, Math.min(top, innerHeight - height - 8))}px`;
    menu.style.left = `${Math.max(8, left)}px`;

    const choices = () => [...menu.querySelectorAll('button')];
    const root = menu.getRootNode() as Document | ShadowRoot;
    const self: Open = {
      close: (refocus) => {
        setShown(false);
        if (refocus) from.focus({ preventScroll: true });
      },
      move: (by) => {
        const all = choices();
        const now = all.indexOf(root.activeElement as HTMLButtonElement);
        const next =
          by === 'first'
            ? 0
            : by === 'last'
              ? all.length - 1
              : (now + by + all.length) % all.length;
        all[next]?.focus();
      },
    };
    open?.close(false);
    open = self;
    (menu.querySelector<HTMLElement>('[aria-checked="true"]') ?? choices()[0])?.focus({
      preventScroll: true,
    });
    const outside = (event: Event) => {
      if (!event.composedPath().some((node) => node === menu || node === from)) self.close(false);
    };
    const key = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && menuKey(event)) event.preventDefault();
    };
    window.addEventListener('pointerdown', outside, true);
    menu.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      if (open === self) open = null;
    };
  }, [shown]);

  return (
    <>
      <button
        ref={button}
        type="button"
        class={look ?? 'btn quiet square'}
        aria-label={name}
        title={children ? undefined : name}
        aria-haspopup="menu"
        aria-expanded={shown}
        onClick={(event) => event.isTrusted && setShown(!shown)}
      >
        {children ?? <Icon name="dots" />}
      </button>
      {shown && (
        <div ref={list} class="menu" role="menu" aria-label={name}>
          {caption && <p role="presentation">{caption}</p>}
          {items.map((item, i) => {
            if (item === 'line') return <hr key={i} />;
            const { text, hint, checked, danger, act, point } = item;
            return (
              // biome-ignore lint/a11y/useAriaPropsSupportedByRole: only given with the role that has it
              <button
                key={i}
                type="button"
                role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                aria-checked={checked}
                class={danger ? 'danger' : ''}
                onPointerEnter={() => point?.(true)}
                onPointerLeave={() => point?.(false)}
                onClick={(event) => {
                  if (!event.isTrusted) return;
                  point?.(false);
                  setShown(false);
                  button.current?.focus({ preventScroll: true });
                  act();
                }}
              >
                <span class="text">
                  {text}
                  {hint && <small>{hint}</small>}
                </span>
                {checked && <Icon name="check" />}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
