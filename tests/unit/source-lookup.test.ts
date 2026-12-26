// Turning a script frame into a file and line through its source map, plain or sectioned.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProbeAnswer } from '../../src/core/source-frames';
import { resolveSource } from '../../src/page/source-lookup';

const PAGE = 'http://localhost:5173/';

// "AAAA" maps column 0 of line 1 to line 1 of the first source; "AAEA" to its line 3.
const map = (source: string) => ({ version: 3, sources: [source], names: [], mappings: 'AAEA' });

const answer = (script: string, line = 1, column = 1): ProbeAnswer => ({
  framework: 'react',
  levels: [{ name: 'button', stack: `Error\n    at Button (${PAGE}${script}:${line}:${column})` }],
});

function serve(files: Record<string, string>) {
  const fetched: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);
    const body = files[url.replace(PAGE, '')];
    return new Response(body ?? 'not found', { status: body === undefined ? 404 : 200 });
  });
  return fetched;
}

const inline = (value: object) =>
  `code();\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(value)).toString('base64')}`;

afterEach(() => vi.unstubAllGlobals());

describe('source maps', () => {
  it('reads a plain inline map, with sources next to the script', async () => {
    serve({ 'src/a/Button.tsx': inline(map('Button.tsx')) });
    const found = await resolveSource(answer('src/a/Button.tsx'), PAGE);
    expect(found.rendered).toEqual({ file: 'src/a/Button.tsx', line: 3, column: 1 });
  });

  it('reads a sectioned map in a file, as Turbopack makes', async () => {
    const sectioned = {
      version: 3,
      sources: [],
      sections: [
        { offset: { line: 0, column: 0 }, map: map('file:///home/sam/shop/src/First.tsx') },
        { offset: { line: 10, column: 0 }, map: map('file:///home/sam/shop/src/Second.tsx') },
      ],
    };
    const fetched = serve({
      'chunk-1.js': 'code();\n//# sourceMappingURL=chunk-1.js.map',
      'chunk-1.js.map': JSON.stringify(sectioned),
    });
    const found = await resolveSource(answer('chunk-1.js', 11), PAGE);
    // Never the path on disk.
    expect(found.rendered).toEqual({ file: 'src/Second.tsx', line: 3, column: 1 });
    expect(fetched).toHaveLength(2);
  });

  it('ignores a map on another address and a script that is missing', async () => {
    const fetched = serve({ 'other.js': '//# sourceMappingURL=https://elsewhere.example/x.map' });
    expect((await resolveSource(answer('other.js'), PAGE)).rendered).toBeUndefined();
    expect((await resolveSource(answer('gone.js'), PAGE)).rendered).toBeUndefined();
    expect(fetched.every((url) => url.startsWith(PAGE))).toBe(true);
  });

  it('tries again after a download that failed', async () => {
    serve({});
    expect((await resolveSource(answer('late.js'), PAGE)).rendered).toBeUndefined();
    serve({ 'late.js': inline(map('late.js')) });
    expect((await resolveSource(answer('late.js'), PAGE)).rendered?.line).toBe(3);
  });
});
