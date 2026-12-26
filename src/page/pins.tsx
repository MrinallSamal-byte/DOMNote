import type { Attach, Note } from '../core/schema';
import { STATUS_LABELS } from '../core/status';
import { px } from './px';

export type Pin = { note: Note; state: Attach; x: number; y: number };

const GROUP_WITHIN = 24;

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

export type PinsProps = {
  pins: Pin[];
  open: number | null;
  setOpen: (number: number | null) => void;
  confirm: (noteId: string) => void;
  repick: (noteId: string) => void;
};

export function Pins({ pins, open, setOpen, confirm, repick }: PinsProps) {
  return (
    <>
      {groupPins(pins).map((group) => {
        const first = group[0];
        if (!first) return null;
        const { note } = first;
        const maybe = group.some((p) => p.state === 'maybe');
        const shown = open === note.number;
        const names = group.map((p) => `N${p.note.number}`).join(', ');
        return (
          <div key={note.id}>
            <button
              type="button"
              class={`pin ${note.status}${maybe ? ' maybe' : ''}`}
              style={px({ left: first.x, top: first.y })}
              aria-expanded={shown}
              aria-label={`Note ${names}, ${STATUS_LABELS[note.status]}${maybe ? ', maybe the wrong place' : ''}`}
              onClick={(e) => e.isTrusted && setOpen(shown ? null : note.number)}
            >
              {group.length > 1 ? `${group.length}×` : note.number}
            </button>
            {shown && (
              <div
                class="panel popover"
                style={px({
                  left: Math.max(8, Math.min(first.x, window.innerWidth - 296)),
                  top: Math.max(8, Math.min(first.y + 30, window.innerHeight - 220)),
                })}
              >
                <ul>
                  {group.map((pin) => (
                    <li key={pin.note.id}>
                      <strong>N{pin.note.number}</strong> · {STATUS_LABELS[pin.note.status]}
                      <div>{pin.note.remark || `Text: ${pin.note.textEdit?.to ?? ''}`}</div>
                      {pin.state === 'maybe' && (
                        <>
                          <p class="note warn">Is this still the right place?</p>
                          <div class="row">
                            <button
                              type="button"
                              onClick={(e) => e.isTrusted && confirm(pin.note.id)}
                            >
                              Yes, it is
                            </button>
                            <button
                              type="button"
                              onClick={(e) => e.isTrusted && repick(pin.note.id)}
                            >
                              Pick again
                            </button>
                          </div>
                        </>
                      )}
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
