// The user's choices about how picking is switched on.

import { z } from 'zod';

export const HOLD_KEYS = ['alt+shift', 'ctrl+shift', 'ctrl+alt'] as const;
export type HoldKeys = (typeof HOLD_KEYS)[number];

/** Where the bar sits on the page. */
export const DOCK_PLACES = [
  'bottom middle',
  'bottom left',
  'bottom right',
  'top middle',
  'top left',
  'top right',
] as const;
export type Dock = (typeof DOCK_PLACES)[number];

/**
 * The guide on the page. It shows by itself until the first note, or `again` when asked for;
 * `last` is its hint after a note, and `done` is finished or skipped.
 */
export const GUIDE = ['new', 'again', 'last', 'done'] as const;

export const settingsSchema = z.object({
  /** Picking is on while these are held down. */
  hold: z.enum(HOLD_KEYS).catch('alt+shift'),
  /** For those who cannot hold keys: picking stays on until Done is pressed. */
  keepPicking: z.boolean().catch(false),
  dock: z.enum(DOCK_PLACES).catch('bottom middle'),
  guide: z.enum(GUIDE).catch('new'),
});
export type Settings = z.infer<typeof settingsSchema>;

export const readSettings = (value: unknown): Settings =>
  settingsSchema.parse(typeof value === 'object' && value ? value : {});

export type Modifiers = {
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
};

/** Exactly these keys: another one held with them means another shortcut. */
export function isHolding(hold: HoldKeys, keys: Modifiers): boolean {
  if (keys.metaKey) return false;
  return (
    keys.altKey === hold.includes('alt') &&
    keys.shiftKey === hold.includes('shift') &&
    keys.ctrlKey === hold.includes('ctrl')
  );
}

/** The keys one by one, as they are printed on the keyboard. */
function holdNames(hold: HoldKeys, mac: boolean): string[] {
  const names = { alt: mac ? 'Option' : 'Alt', shift: 'Shift', ctrl: 'Ctrl' };
  return hold.split('+').map((key) => names[key as keyof typeof names]);
}

export const holdLabel = (hold: HoldKeys, mac: boolean): string => holdNames(hold, mac).join('+');
