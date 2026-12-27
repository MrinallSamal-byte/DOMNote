// The icons, drawn on a 16 by 16 grid in one line weight. They always stand beside words or
// carry a name of their own on the button, so they are hidden from screen readers here.

const PATHS = {
  pick: 'M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3M8 5.75v4.5M5.75 8h4.5',
  page: 'M4 2.5h5.5L12.5 5.5v8h-8.5zM9.25 2.75V5.75h3M6 8.5h4.5M6 11h3',
  close: 'M4 4l8 8M12 4l-8 8',
  down: 'M4.5 6.5L8 10l3.5-3.5',
  dots: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  back: 'M9.75 3.5L5.25 8l4.5 4.5',
  next: 'M6.25 3.5l4.5 4.5-4.5 4.5',
  settings: 'M2.5 5h6M12 5h1.5M2.5 11h1.5M7.5 11h6M10.25 3.25v3.5M5.75 9.25v3.5',
  try: 'M2.5 4.5h7M12.5 4.5h1M2.5 11.5h1M6.5 11.5h7M11 3v3M5 10v3',
  more: 'M8 3.5v9M3.5 8h9',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  check: 'M3 8.5l3.25 3.25L13 4.75',
  warn: 'M8 2.75L14 13H2zM8 6.5v3M8 11.2v.3',
  undo: 'M5.75 3L3 5.75 5.75 8.5M3.25 5.75h5.5a4 4 0 010 8H6',
  goto: 'M7 3.5H3v9.5h9.5V9M9 2.75h4.25V7M13 3L7.5 8.5',
  trash: 'M3 4.75h10M6 4.5V2.75h4V4.5M4.25 4.75l.6 8.5h6.3l.6-8.5M6.75 7.25v3.5M9.25 7.25v3.5',
  pin: 'M3.5 13.5v-11M3.5 3h9l-2.25 3 2.25 3h-9',
  save: 'M8 2.5v7.25M4.75 6.75L8 10l3.25-3.25M2.75 13.25h10.5',
  open: 'M8 10V2.75M4.75 5.75L8 2.5l3.25 3.25M2.75 13.25h10.5',
  freeze: 'M5.75 3.5v9M10.25 3.5v9',
  play: 'M5 3.25v9.5L12.5 8z',
  search: 'M7 11.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM10.4 10.4l3.1 3.1',
  shield: 'M8 2.25l5 1.75v4c0 3-2.25 4.9-5 5.75C5.25 12.9 3 11 3 8V4z',
  camera: 'M2.5 5h2.75L6.5 3.25h3L10.75 5h2.75v8h-11zM8 11a2.25 2.25 0 100-4.5A2.25 2.25 0 008 11z',
  panel: 'M2.5 3h11v10h-11zM9.5 3v10',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      class="icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width={name === 'dots' ? 2.4 : 1.4}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
