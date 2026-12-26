import type { Attach, Note } from '../core/schema';
import { STATUS_LABELS } from '../core/status';
import { Icon, type IconName } from '../ui/icons';
import { KIND_LABELS } from '../ui/words';
import { px } from './px';

export type Pin = { note: Note; state: Attach; x: number; y: number };

const GROUP_WITHIN = 24;
const CARD_WIDTH = 292;

/** Pins closer than 24 px share one marker with a count. */
export function groupPins(pins: Pin[]): Pin[][] {
  const groups: Pin[][] = [];
  const cells = new Map<string, Pin[][]>();
  for (const pin of [...pins].sort((a, b) => a.note.number - b.note.number)) {
    const cx = Math.floor(pin.x / GROUP_WITHIN);
    const cy = Math.floor(pin.y / GROUP_WITHIN);
    let joined: Pin[] | undefined;
    for (let x = cx - 1; x <= cx + 1 && !joined; x++) {
      for (let y = cy - 1; y <= cy + 1 && !joined; y++) {
        joined = cells.get(`${x}:${y}`)?.find((group) => {
          const first = group[0];
          return !!first && Math.hypot(first.x - pin.x, first.y - pin.y) < GROUP_WITHIN;
        });
      }
    }
    if (joined) joined.push(pin);
    else {
      const group = [pin];
      groups.push(group);
      const key = `${cx}:${cy}`;
      cells.set(key, [...(cells.get(key) ?? []), group]);
    }
  }
  return groups;
}

/** A sign besides the colour, so that colour is never the only thing that tells. */
const SIGNS: Partial<Record<Note['status'], IconName>> = {
  done: 'check',
  answered: 'check',
  accepted: 'check',
  needs_answer: 'warn',
  not_done: 'warn',
  missed: 'warn',
  reopened: 'undo',
};

export type PinsProps = {
  pins: Pin[];
  /** Something under a pin can be picked: pins step back and let the mouse through. */
  through: boolean;
  open: number | null;
  setOpen: (number: number | null) => void;
  confirm: (noteId: string) => void;
  repick: (noteId: string) => void;
  openNote: (noteId: string) => void;
};

export function Pins({ pins, through, open, setOpen, confirm, repick, openNote }: PinsProps) {
  const button = (text: string, act: () => void) => (
    <button type="button" class="btn" onClick={(e) => e.isTrusted && act()}>
      {text}
    </button>
  );
  return (
    <>
      {groupPins(pins).map((group) => {
        const first = group[0];
        if (!first) return null;
        const { note } = first;
        const maybe = group.some((p) => p.state === 'maybe');
        const shown = open === note.number;
        const names = group.map((p) => `N${p.note.number}`).join(', ');
        const sign = maybe ? 'warn' : SIGNS[note.status];
        return (
          <div key={note.id}>
            <button
              type="button"
              class={`pin ${note.kind} ${note.status}${maybe ? ' maybe' : ''}${through ? ' through' : ''}`}
              style={px({ left: first.x, top: first.y })}
              aria-expanded={shown}
              aria-label={`Note ${names}, ${STATUS_LABELS[note.status]}${maybe ? ', maybe the wrong place' : ''}`}
              onClick={(e) => e.isTrusted && setOpen(shown ? null : note.number)}
            >
              {group.length > 1 ? `${note.number} +${group.length - 1}` : note.number}
              {sign && <Icon name={sign} />}
            </button>
            {shown && (
              <div
                class="panel card"
                style={px({
                  left: Math.max(8, Math.min(first.x, window.innerWidth - CARD_WIDTH - 8)),
                  top: Math.max(8, Math.min(first.y + 32, window.innerHeight - 180)),
                })}
              >
                <ul>
                  {group.map((pin) => (
                    <li key={pin.note.id}>
                      <div class="top">
                        <b>
                          N{pin.note.number} · {KIND_LABELS[pin.note.kind]}
                        </b>
                        <span>{STATUS_LABELS[pin.note.status]}</span>
                      </div>
                      <p>
                        {pin.note.remark ||
                          (pin.note.textEdit
                            ? `New words: ${pin.note.textEdit.to}`
                            : 'Values tried on the page')}
                      </p>
                      {pin.state === 'maybe' && (
                        <p class="say">The page has changed. Is this still the right place?</p>
                      )}
                      <div class="do">
                        {pin.state === 'maybe' && button('Yes, it is', () => confirm(pin.note.id))}
                        {pin.state === 'maybe' && button('Pick again', () => repick(pin.note.id))}
                        {button('Open note', () => openNote(pin.note.id))}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
