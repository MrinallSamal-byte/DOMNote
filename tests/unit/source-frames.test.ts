import { describe, expect, it } from 'vitest';
import {
  assembleSource,
  frameKind,
  parseStack,
  rootFromServerFrame,
  tidyPath,
} from '../../src/core/source-frames';

// Saved shapes of React's development stacks.
const NEXT_SERVER = `Error: react-stack-top-frame
    at fakeJSXCallSite (about://React/Server/file:///Users/sam/shop/.next/dev/server/chunks/ssr/x.js?1:5:1)
    at Home (about://React/Server/file:///Users/sam/shop/.next/dev/server/chunks/ssr/%5Broot%5D.js?3:41:263)
    at Array.map (<anonymous>)
    at react_stack_bottom_frame (about://React/Server/file:///Users/sam/shop/node_modules/react/index.js?2:1:1)
    at Below (about://React/Server/file:///Users/sam/shop/never.js?4:1:1)`;

const VITE = `Error: react-stack-top-frame
    at exports.jsxDEV (http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:193:13)
    at BuyButton (http://localhost:5173/src/components/BuyButton.tsx:20:23)
    at Object.react_stack_bottom_frame (http://localhost:5173/node_modules/.vite/deps/react-dom_client.js?v=1:12868:12)`;

const NEXT_CLIENT = `Error: react-stack-top-frame
    at exports.jsxDEV (http://localhost:3000/_next/static/chunks/node_modules_next_dist_compiled_1.js:338:13)
    at BuyButton (http://localhost:3000/_next/static/chunks/(shop)/src_components_2.js:19:416)
    at Object["react-stack-bottom-frame"] (http://localhost:3000/_next/static/chunks/x.js:1:1)`;

describe('reading stacks', () => {
  it('reads Next.js server frames and stops at the bottom frame', () => {
    const frames = parseStack(NEXT_SERVER);
    expect(frames.map((f) => [f.name, f.line, f.column])).toEqual([['Home', 41, 263]]);
    expect(frameKind(frames[0] as (typeof frames)[number], 'http://localhost:3000')).toBe(
      'next-server',
    );
    expect(rootFromServerFrame(frames[0]?.url ?? '')).toBe('/Users/sam/shop');
  });

  it('reads Vite frames and ignores dependencies', () => {
    const frames = parseStack(VITE);
    expect(frames.map((f) => f.name)).toEqual(['BuyButton']);
    expect(frameKind(frames[0] as (typeof frames)[number], 'http://localhost:5173')).toBe('script');
    expect(frameKind(frames[0] as (typeof frames)[number], 'http://localhost:9999')).toBe('ignore');
  });

  it('keeps brackets that belong to a path', () => {
    const frames = parseStack(NEXT_CLIENT);
    expect(frames).toEqual([
      {
        name: 'BuyButton',
        url: 'http://localhost:3000/_next/static/chunks/(shop)/src_components_2.js',
        line: 19,
        column: 416,
      },
    ]);
  });

  it('copes with rubbish', () => {
    expect(parseStack('not a stack\n    at nowhere\n    at (x)')).toEqual([]);
  });
});

describe('paths', () => {
  it.each([
    ['src/app/page.tsx', undefined, 'src/app/page.tsx'],
    ['/Users/sam/shop/src/app/page.tsx', '/Users/sam/shop', 'src/app/page.tsx'],
    ['/Users/sam/shop/src/app/page.tsx', undefined, 'src/app/page.tsx'],
    ['/home/sam/app/index.tsx', undefined, 'app/index.tsx'],
    ['/home/sam/shop/main.tsx', undefined, 'main.tsx'],
    ['C:\\Users\\sam\\shop\\components\\Card.tsx', undefined, 'components/Card.tsx'],
    ['file:///Users/sam/shop/pages/index.js', undefined, 'pages/index.js'],
    ['/@fs/home/sam/lib/util.ts', undefined, 'lib/util.ts'],
    [
      'turbopack:///[project]/src/components/BuyButton.tsx',
      undefined,
      'src/components/BuyButton.tsx',
    ],
    ['webpack-internal:///(app-pages-browser)/./src/a.tsx', undefined, 'src/a.tsx'],
    ['/var/www/private-client/index.tsx', undefined, 'index.tsx'],
  ])('%s becomes %s', (file, root, path) => {
    expect(tidyPath(file, root)).toBe(path);
  });

  it('names server files from the app folder, wherever next dev was started', () => {
    const root = '/Users/sam/repo/apps/web';
    expect(tidyPath('apps/web/src/app/page.tsx', root)).toBe('src/app/page.tsx');
    expect(tidyPath('web/app/page.tsx', root)).toBe('app/page.tsx');
    expect(tidyPath('src/app/page.tsx', root)).toBe('src/app/page.tsx');
    // The project folder is itself called "app".
    expect(tidyPath('app/page.tsx', '/home/sam/app')).toBe('app/page.tsx');
    expect(tidyPath('app/components/x.tsx', '/home/sam/app')).toBe('app/components/x.tsx');
  });

  it.each([
    '/Users/sam/shop/node_modules/next/dist/client/link.js',
    'turbopack:///[project]/node_modules/react/index.js',
    'http/.next/server/x.js',
    '',
  ])('drops library and generated files: %s', (file) => {
    expect(tidyPath(file)).toBeNull();
  });

  it('never returns an absolute path or a user name', () => {
    const inputs = [
      '/Users/sam/a.ts',
      '/home/sam/deep/er/b.ts',
      'C:/Users/sam/c.ts',
      '//server/share/d.ts',
      '/Users/sam/src/x/e.ts',
    ];
    for (const input of inputs) {
      const out = tidyPath(input) ?? '';
      expect(out.startsWith('/'), input).toBe(false);
      expect(out, input).not.toContain('sam');
    }
  });
});

describe('putting levels together', () => {
  const at = (file: string, line: number) => ({ file, line });

  it('gives the written line, the places that use it, and the component path', () => {
    const source = assembleSource([
      { name: 'button', loc: at('src/components/BuyButton.tsx', 7) },
      { name: 'BuyButton', loc: at('src/app/page.tsx', 12) },
      { name: 'Card', loc: at('src/app/page.tsx', 11) },
      { name: 'Home' },
    ]);
    expect(source.level).toBe('exact');
    expect(source.rendered).toEqual(at('src/components/BuyButton.tsx', 7));
    expect(source.usedAt).toEqual([at('src/app/page.tsx', 12), at('src/app/page.tsx', 11)]);
    expect(source.components).toEqual(['Home', 'Card', 'BuyButton']);
  });

  it('leaves "written at" empty for an element made by a library, as with next/link', () => {
    const source = assembleSource([
      { name: 'a' },
      { name: 'LinkComponent', loc: at('src/app/page.tsx', 16) },
      { name: 'Home' },
    ]);
    expect(source.rendered).toBeUndefined();
    expect(source.usedAt).toEqual([at('src/app/page.tsx', 16)]);
    expect(source.components).toEqual(['Home']);
  });

  it('keeps names when no line was found, and says clues when there are none', () => {
    expect(
      assembleSource([{ name: 'h1' }, { name: 'Home' }, { name: 'InnerLayoutRouter' }]),
    ).toMatchObject({ level: 'component', components: ['Home'] });
    expect(assembleSource([{ name: 'h1' }]).level).toBe('clues');
    expect(assembleSource([]).level).toBe('clues');
  });
});
