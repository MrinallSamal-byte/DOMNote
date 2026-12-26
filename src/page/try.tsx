// The part of the note box where values are tried on the page.

import type { StyleChange, StyleProperty } from '../core/schema';

export type TryProps = {
  /** What each thing is on the page without any change. */
  current: Record<StyleProperty, string>;
  tried: StyleChange[];
  /** The element's words, when they can be changed here. */
  words: { from: string; to: string } | null;
  showingBefore: boolean;
  setValue: (property: StyleProperty, value: string | null) => void;
  setWords: (value: string) => void;
  compare: (before: boolean) => void;
  reset: () => void;
};

const LENGTHS: [StyleProperty, string, number][] = [
  ['font-size', 'Text size', 1],
  ['padding', 'Space inside', 0],
  ['margin', 'Space around', 0],
  ['width', 'Width', 1],
  ['height', 'Height', 1],
];

const COLOURS: [StyleProperty, string][] = [
  ['color', 'Text colour'],
  ['background-color', 'Background'],
];

const pixels = (value: string) => Math.round(Number.parseFloat(value) || 0);

export function TryPanel(props: TryProps) {
  const { current, tried, words } = props;
  const chosen = (property: StyleProperty) => tried.find((t) => t.property === property)?.to;
  const changed = tried.length > 0 || (!!words && words.to !== words.from);
  return (
    <fieldset class="try" aria-label="Try changes on the page">
      {words && (
        <label class="wide">
          <span>Words</span>
          <input
            type="text"
            class={words.to !== words.from ? 'changed' : ''}
            value={words.to}
            maxLength={2000}
            onInput={(e) => props.setWords(e.currentTarget.value)}
          />
        </label>
      )}
      {LENGTHS.map(([property, name, min]) => (
        <label key={property}>
          <span>{name}</span>
          <input
            type="number"
            class={chosen(property) ? 'changed' : ''}
            min={property === 'margin' ? -500 : min}
            max={4000}
            step={1}
            value={pixels(chosen(property) ?? current[property])}
            onInput={(e) => {
              const raw = e.currentTarget.value;
              if (!/^-?\d{1,4}$/.test(raw)) return;
              const number = Math.max(property === 'margin' ? -500 : min, Number(raw));
              props.setValue(property, `${number}px`);
            }}
          />
        </label>
      ))}
      {COLOURS.map(([property, name]) => {
        const value = chosen(property) ?? current[property];
        const solid = /^#[0-9a-f]{6}$/i.test(value);
        return (
          <label key={property}>
            <span>{name}</span>
            <input
              type="color"
              class={`${chosen(property) ? 'changed' : ''} ${solid ? '' : 'none'}`}
              title={solid ? value : 'None, or see-through'}
              value={solid ? value : '#ffffff'}
              onInput={(e) => props.setValue(property, e.currentTarget.value)}
            />
          </label>
        );
      })}
      <div class="foot wide">
        <button
          type="button"
          class="btn"
          aria-pressed={props.showingBefore}
          disabled={!changed}
          onClick={(e) => e.isTrusted && props.compare(!props.showingBefore)}
        >
          Show before
        </button>
        <button
          type="button"
          class="btn"
          disabled={!changed}
          onClick={(e) => e.isTrusted && props.reset()}
        >
          Undo changes
        </button>
      </div>
      <p class="small wide">
        A preview only. The page goes back when you save, and the AI gets the exact values.
      </p>
    </fieldset>
  );
}
