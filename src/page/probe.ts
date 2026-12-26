// Runs in the page's own world, read only. It reads React's development data for one element
// and, on development sites, keeps the last errors for Fix notes. It holds no secrets.

type Owner = {
  type?: unknown;
  name?: unknown;
  owner?: Owner | null;
  _debugOwner?: Owner | null;
  _debugStack?: unknown;
  debugStack?: unknown;
  _debugSource?: { fileName?: unknown; lineNumber?: unknown; columnNumber?: unknown } | null;
  return?: Owner | null;
};

const MAX_LEVELS = 12;
const MAX_STACK = 40 * 2000;

function fiberOf(element: Element): Owner | null {
  for (let el: Element | null = element; el; el = el.parentElement) {
    const key = Object.keys(el).find(
      (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'),
    );
    if (key) return (el as unknown as Record<string, Owner>)[key] ?? null;
  }
  return null;
}

function nameOf(owner: Owner): string | undefined {
  const type = owner.type as
    | string
    | { displayName?: string; name?: string; render?: { name?: string }; type?: { name?: string } }
    | undefined;
  if (typeof type === 'string') return type;
  const name =
    type?.displayName || type?.name || type?.render?.name || type?.type?.name || owner.name;
  return typeof name === 'string' && name ? name.slice(0, 100) : undefined;
}

export function readLevels(element: Element) {
  const levels: {
    name?: string | undefined;
    stack?: string;
    source?: { fileName: string; lineNumber: number; columnNumber?: number };
  }[] = [];
  let owner = fiberOf(element);
  for (let i = 0; owner && i < MAX_LEVELS; i++, owner = owner._debugOwner ?? owner.owner ?? null) {
    const stack = ((owner._debugStack ?? owner.debugStack) as { stack?: unknown } | undefined)
      ?.stack;
    const old = owner._debugSource;
    levels.push({
      name: nameOf(owner),
      ...(typeof stack === 'string' ? { stack: stack.slice(0, MAX_STACK) } : {}),
      ...(old && typeof old.fileName === 'string' && typeof old.lineNumber === 'number'
        ? {
            source: {
              fileName: old.fileName.slice(0, 2000),
              lineNumber: old.lineNumber,
              ...(typeof old.columnNumber === 'number' ? { columnNumber: old.columnNumber } : {}),
            },
          }
        : {}),
    });
  }
  return levels;
}

function framework(levels: unknown[]): 'next' | 'react' | 'other' {
  if ('next' in window || document.querySelector('script[src*="/_next/"]')) return 'next';
  return levels.length ? 'react' : 'other';
}

export function installProbe(): void {
  const global = window as unknown as { __domnoteProbe?: boolean };
  if (global.__domnoteProbe) return;
  global.__domnoteProbe = true;

  const channels = new Set<string>();
  const errors: string[] = [];
  let watching = false;

  const reply = (channel: string, kind: string, value: unknown) =>
    window.dispatchEvent(new CustomEvent(`${channel}:${kind}`, { detail: JSON.stringify(value) }));

  const keep = (value: unknown) => {
    try {
      const text = value instanceof Error ? `${value.name}: ${value.message}` : String(value ?? '');
      if (!text) return;
      errors.push(text.slice(0, 300));
      if (errors.length > 20) errors.shift();
    } catch {
      // Some objects cannot be turned into text.
    }
  };

  const watch = () => {
    if (watching) return;
    watching = true;
    window.addEventListener('error', (e) => keep(e.error ?? e.message));
    window.addEventListener('unhandledrejection', (e) => keep(e.reason));
    const original = console.error;
    console.error = (...args: unknown[]) => {
      keep(args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '));
      original.apply(console, args);
    };
  };

  window.addEventListener('domnote-probe-hello', (event) => {
    const channel = (event as CustomEvent<unknown>).detail;
    if (typeof channel !== 'string' || !/^domnote-[a-z0-9-]{8,60}$/.test(channel)) return;
    if (channels.has(channel) || channels.size > 20) return;
    channels.add(channel);
    window.addEventListener(
      `${channel}:source`,
      (request) => {
        const element = request.composedPath()[0];
        if (!(element instanceof Element)) return;
        const levels = readLevels(element);
        reply(channel, 'answer', { levels, framework: framework(levels) });
      },
      true,
    );
    window.addEventListener(`${channel}:watch-errors`, watch);
    window.addEventListener(`${channel}:errors`, () => reply(channel, 'errors-answer', errors));
  });
}
